# 吸收总账

> 三类对象（AIStudio、hermes 智能体团队、swarm-yuan）乘四类材料（文章、论文、报告；代码仓；技能包；上游版本差量）的唯一查重、挂账与回看账本。规程正本：`team/skills/devops/article-methodology-fusion/SKILL.md` 的「跨对象总规程」一节；入口规则：仓规第 15 条；守门：`custom/__tests__/absorption-ledger.test.ts`。
> 取值：深度＝源码级、全文级、摘要级；裁决词＝吸收、收缩吸收、等效印证、记档待定、不吸收；成色＝语义、机制、效力；默认行为变更＝有、无。计数写成以斜杠分隔的非负整数，裁决计数五段、成色计数三段，顺序同上。来源档没写的事实记「未声明」，没有外来材料可裁的轮次记「不适用」。
> 用法：吸收轮开工先在表一按来源查同源；收口在表一加一行，记档待定项逐条进表二，编号在表内唯一、新号接本表最大号并追加在表尾；下一次吸收轮读出表里已到回看日的行并汇报。表二的「提出处」写提出它的轮次编号；治理类事项写规格的仓内路径，或只写规格文件名（不带目录时按规格目录 `docs/superpowers/specs/` 去找），行号写在「事项」里。本账只收 AIStudio 仓内发起的轮次；hermes 夜间自主跑的轮次不入账，其裁决记录留在宿主 `~/.hermes/shared/research/`。
> 回填口径（L001 到 L022，2026-10-24 至 2026-11-27）：深度与默认行为变更只取来源档明文写出的档位，来源档没有用这几个词表述的一律记未声明；裁决计数与成色计数因来源档没有按统一词表给出计数，记未声明，其中 L017、L022 没有外来材料，记不适用。各轮实际做了什么、验证到什么程度，以来源档为准，本账不做转述。

## 一、轮次

| 编号 | 日期 | 来源 | 深度 | 对象 | 裁决计数 | 成色计数 | 默认行为变更 | 来源档 | 回看日 |
|---|---|---|---|---|---|---|---|---|---|
| L001 | 2026-10-24 | 《多 Agent 群体协作的评测基准设计方法》（微信公众号文章） | 未声明 | AIStudio | 未声明 | 未声明 | 未声明 | `docs/superpowers/specs/2026-10-24-swarm-eval-benchmark-absorption.md` | 2026-12-23 |
| L002 | 2026-10-25 | 《AI Agent 数据飞轮：让每个 Bad Case 自动长成资产》（微信公众号文章） | 未声明 | AIStudio | 未声明 | 未声明 | 有 | `docs/superpowers/specs/2026-10-25-agent-data-flywheel-absorption.md` | 2026-12-24 |
| L003 | 2026-10-26 | 《京东零售技术架构负责人贺岩：企业级AI研发闭环体系的搭建与实战》（演讲实录文章） | 未声明 | AIStudio | 未声明 | 未声明 | 未声明 | `docs/superpowers/specs/2026-10-26-joyai-closed-loop-absorption.md` | 2026-12-25 |
| L004 | 2026-10-27 | kimi-code 2.3.3 等上游版本差异 | 未声明 | AIStudio | 未声明 | 未声明 | 有 | `docs/superpowers/specs/2026-10-27-version-diff-absorption.md` | 2026-12-26 |
| L005 | 2026-10-30 | HelixHarness（两篇微信公众号文章，加 GitHub didi/helixharness 源码 1.0.0） | 源码级 | AIStudio、swarm-yuan | 未声明 | 未声明 | 有 | `docs/superpowers/specs/2026-10-30-helixharness-absorption.md` | 2026-12-29 |
| L006 | 2026-10-30 | ub-mode（GitHub unclebob/ub-mode 技能包） | 未声明 | swarm-yuan | 未声明 | 未声明 | 无 | `docs/superpowers/specs/2026-10-30-swarm-yuan-ub-mode-absorption.md` | 2026-12-29 |
| L007 | 2026-10-31 | RSI 论文 14 篇，另核对三棵 vendor 树的版本 | 摘要级 | AIStudio | 未声明 | 未声明 | 有 | `docs/superpowers/specs/2026-10-31-daily-research-absorption.md` | 2026-12-30 |
| L008 | 2026-11-03 | addyosmani/agent-skills、mattpocock/skills、pstack 三套技能包 | 源码级 | swarm-yuan | 未声明 | 未声明 | 有 | `docs/superpowers/specs/2026-11-03-swarm-yuan-absorption-pstack-evals.md` | 2027-01-02 |
| L009 | 2026-11-05 | 《AI Native 工程体系》五篇（赞恩的AI工坊） | 全文级 | AIStudio、hermes 智能体团队 | 未声明 | 未声明 | 有 | `docs/superpowers/specs/2026-11-05-ainative-absorption.md` | 2027-01-04 |
| L010 | 2026-11-05 | arXiv 四篇：Harness²、Evo²、RRSI、OO-Harness（其中两篇有开源仓） | 源码级 | AIStudio | 未声明 | 未声明 | 有 | `docs/superpowers/specs/2026-11-05-four-rsi-papers-absorption.md` | 2027-01-04 |
| L011 | 2026-11-07 | Ponytail、Headroom 两个代码仓 | 源码级 | swarm-yuan | 未声明 | 未声明 | 有 | `docs/superpowers/specs/2026-11-07-ponytail-headroom-absorption.md` | 2027-01-06 |
| L012 | 2026-11-11 | zcode 上游 v3.18.0 与 Qwen Code 1.0 | 源码级 | AIStudio | 未声明 | 未声明 | 有 | `docs/superpowers/specs/2026-11-11-zcode-3180-sync-and-qwen-absorb.md` | 2027-01-10 |
| L013 | 2026-11-12 | 《AI Agent 手册》aliyun/ai-agent-handbook 第 03 到 24 章 | 未声明 | AIStudio、hermes 智能体团队 | 未声明 | 未声明 | 无 | `docs/superpowers/specs/2026-11-12-ai-agent-handbook-absorption.md` | 2027-01-11 |
| L014 | 2026-11-16 | 《Building always-on agents》中文拆解稿 | 未声明 | AIStudio、hermes 智能体团队 | 未声明 | 未声明 | 有 | `docs/superpowers/specs/2026-11-16-always-on-agents-absorption.md` | 2027-01-15 |
| L015 | 2026-11-20 | Agnes Harness（量子位文章，加论文 21 页、报告 5 页、README 三份一手材料） | 未声明 | AIStudio | 未声明 | 未声明 | 无 | `docs/superpowers/specs/2026-11-20-agnes-harness-absorption.md` | 2027-01-19 |
| L016 | 2026-11-20 | RSI 生命周期综述（论文加公众号导读） | 全文级 | AIStudio | 未声明 | 未声明 | 无 | `docs/superpowers/specs/2026-11-20-rsi-lifecycle-absorption.md` | 2027-01-19 |
| L017 | 2026-11-21 | 无外来材料：推演融入产品的定性与路线图（用户立法） | 不适用 | AIStudio | 不适用 | 不适用 | 未声明 | `docs/superpowers/specs/2026-11-21-sim-product-absorption-roadmap.md` | 2027-01-20 |
| L018 | 2026-11-23 | RSI 递归理论的知乎解读文章 | 全文级 | AIStudio | 未声明 | 未声明 | 无 | `docs/superpowers/specs/2026-11-23-rsi-recursive-theory.md` | 2027-01-22 |
| L019 | 2026-11-25 | zcode 4.0 能力对照报告 | 未声明 | AIStudio | 未声明 | 未声明 | 未声明 | `docs/superpowers/specs/2026-11-25-zcode-400-capability-absorption.md` | 2027-01-24 |
| L020 | 2026-11-26 | Trustworthy RSI 综述 arXiv 2610.35193（82 页）；L007 的同源第二轮 | 全文级 | AIStudio | 未声明 | 未声明 | 有 | `docs/superpowers/specs/2026-11-26-trustworthy-rsi-fulltext.md` | 2027-01-25 |
| L021 | 2026-11-26 | Palantir 自我改进架构（公众号文章，加四篇官方文档） | 全文级 | AIStudio | 未声明 | 未声明 | 有 | `docs/superpowers/specs/2026-11-26-palantir-self-improvement-architecture.md` | 2027-01-25 |
| L022 | 2026-11-27 | 无新材料：Palantir 批七项待裁决事项的用户裁决（L021 的接续轮） | 不适用 | AIStudio | 不适用 | 不适用 | 未声明 | `docs/superpowers/specs/2026-11-27-palantir-rulings-followup.md` | 2027-01-26 |
| L023 | 2026-11-27 | 《人类员工与AI员工协作下的组织管理研究报告（讨论稿）》（课题研究组 2026-11；总账建立前 2026-11-06 执行单元责任台账轮为其同源前轮） | 全文级 | AIStudio | 9/0/8/4/3 | 1/12/3 | 有 | `docs/superpowers/specs/2026-11-27-workunit-framework-align.md` | 2026-12-28 |
| L024 | 2026-11-16 | 《腾讯开源 LoopForge：把 Coding Agent 编成研发团队工作流，告别团队内耗》（微信公众号文章），加 GitHub Tencent/LoopForge 源码；总账建立前执行的同源首轮，2026-11-28 回填 | 未声明 | AIStudio | 未声明 | 未声明 | 未声明 | `docs/superpowers/specs/2026-11-16-loopforge-sop-trust.md` | 2026-12-28 |
| L025 | 2026-11-28 | 《用 LoopForge 迭代 LoopForge：手把手搭一套 24 小时运转的 AI 研发工作台》（微信公众号文章，加 GitHub Tencent/LoopForge 源码 fd039e5）；L024 的同源第二轮 | 源码级 | AIStudio | 3/0/12/9/3 | 1/1/1 | 有 | `docs/superpowers/specs/2026-11-28-loopforge-scheduled-tasks-absorption.md` | 2026-12-28 |
| L026 | 2026-11-28 | 《谷歌又连发2篇RSI，自进化AI大爆发》（公众号 PaperAgent 文章，加 arXiv 2611.18856v1 SIM 与 2611.23476v1 GUARD 两篇论文全文） | 全文级 | AIStudio | 1/4/5/6/4 | 0/5/0 | 有 | `docs/superpowers/specs/2026-11-28-sim-guard-rsi-absorption.md` | 2026-12-28 |
| L027 | 2026-11-29 | 技术组件台账 🔴 候选的第二轮，技术组件台账 🔴 候选的第二轮，10 份增量调研报告（addyosmani/agent-skills 0.6.17→0.6.18、Sage v2.2.0→main、os-taxonomy fc060c46→main、DeepInfer 5537415→nv-dev、element-web v1.12.35→v1.12.36、ARL-Next 移植基线 v1.3.0→v1.5.2、SkillOpt v0.2.0→main 456c、OpenSecurity 2.0→main 200c、OpenExecutive e22e9b23→main 83c、pi-harness v1.5.0→v1.7.0 1659c；存 `~/.hermes/shared/research/<组件>-delta-20261129/REPORT.md`） | 源码级 | AIStudio、hermes 智能体团队 | 27/0/1/50/53 | 17/7/3 | 有 | `docs/superpowers/specs/2026-11-29-ledger-delta-closeout.md` | 2026-12-29 |
| L028 | 2026-11-29 | 无新材料：L027 留下的三项待裁决事项的执行（用户令「按建议完成」，L027 的接续轮）——ARL-Next 可选项 S3 静态接口候选提取落地、DeepInfer 必吸收 M1–M5 补进归档技能副本、决策分层规则提案递给维护角色 | 不适用 | AIStudio、hermes 智能体团队 | 6/0/0/0/0 | 5/0/1 | 无 | `docs/superpowers/specs/2026-11-29-arl-s3-deepinfer-landing.md` | 2026-12-29 |
| L029 | 2026-12-02 | 《你不需要当经理，但必须学会管理｜Claude工程师给的十条AI管理原则（建议收藏）》（公众号 AI组织进化论），加 Addy Osmani《Your coding agents made you a manager》X 一手原文 | 全文级 | AIStudio | 2/1/7/1/1 | 0/1/2 | 有 | `docs/superpowers/specs/2026-12-02-agent-management-verification-absorption-design.md` | 2027-01-01 |
| L030 | 2026-12-02 | 《AI Native IT 组织》与《企业级前线部署工程（FDE）能力成熟度模型》发布前公告两篇微信文章；全文与全部图片已读，210 条要求全文未取得 | 全文级 | AIStudio | 8/5/8/1/3 | 3/6/3 | 有 | `docs/superpowers/specs/2026-12-02-fde-ai-native-organization-design.md` | 2027-01-01 |
| L031 | 2026-12-02 | 《面向多 Agent 并发协作的桌面工作站：OC AgentSpace 正式发布！》（微信公众号文章，腾讯云开发者，2026-12-01；文中观测面板 AgentSight 为独立 MIT 项目 eunomia-bpf/agentsight v1.0.36） | 全文级 | AIStudio | 2/6/3/1/5 | 4/12/1 | 有 | `docs/superpowers/specs/2026-12-02-agent-scene-takeover.md` | 2027-01-01 |
| L032 | 2026-12-02 | 《授人以鱼不如授人以渔：我对企业级 AI 研发提效的思考与实践》（微信公众号「大淘宝技术」，2026-12-02；正文 11,550 字符与 17 张图，5 张内容图逐张核验；同账号异文前轮为 2026-10-23 天猫数字员工两文） | 全文级 | AIStudio | 1/1/12/5/1 | 0/1/1 | 无 | `docs/superpowers/specs/2026-12-02-runtime-evidence-loop.md` | 2027-01-01 |
| L033 | 2026-12-02 | 《AI知识库自进化实践：从对话轨迹到领域资产》（千问AI平台微信公众号文章，全文加 23 张图，另核对 Anthropic 两篇官方参照；限制：无定时扫描、无环境事件监听，只有选中会话后的显式分析——规格 §2） | 全文级 | AIStudio、hermes 智能体团队 | 10/3/3/1/3 | 5/12/11 | 有 | `docs/superpowers/specs/2026-12-02-qianwen-friction-knowledge-evolution-design.md` | 2026-12-30 |
| L034 | 2026-12-03 | 《从代码生成到可信交付：美团 AIDE 数据研发 Agent 实践》《Grok Bot 开源替代：创造属于自己的 AI 打工团队——Rakazo 架构与时序拆解》《PStack官方指南：08-神奇的24条原则》（三篇微信公众号文章；A1/A2 全文级含全部图片，A3 为 L008 同源第三轮；原文与图片存档 `~/.hermes/shared/research/20261203-tri-article-absorption/`） | 全文级 | AIStudio、swarm-yuan | 2/2/14/8/3 | 1/3/1 | 有 | `docs/superpowers/specs/2026-12-03-tri-article-absorption.md` | 2027-01-03 |
| L035 | 2026-12-03 | 用户令「更新升级组件台账到最新版，分析期间的差异并吸收完善」＋追加「包括 swarm yuan skill 吸收借鉴和依赖的各种第三方运行时及 skill」——hermes-studio v0.8.36 换血＋五条 delta 线源码级调研（pi-harness v1.7.0→main 钉 e992b7fa3 1370c／OpenExecutive 85e2fd78→main 99c／Sage 33c48de502→main 30c／x402 e35bf884→870953dbb 80c／addyosmani 0.6.17→0.6.19 91c，报告存 `~/.hermes/shared/research/{pi-harness,openexec,sage,x402}-delta-20261203/` 与 `addyosmani-agent-skills-delta-20261203/`）＋swarm-yuan R153 七行运行时刷新（ocr/openspec/codex-security/impeccable/pi/claude-code/gstack） | 源码级 | AIStudio、hermes 智能体团队、swarm-yuan | 21/0/13/37/36 | 8/9/4 | 有 | `docs/superpowers/specs/2026-12-03-tech-ledger-refresh-delta-absorption.md` | 2027-01-06 |
| L036 | 2026-12-04 | 用户令「合入main 清理无用分支，更新并发版（更新hermes agent 及 teams的profile，swarm yuan skills 及其依赖）」并追问各面是否都是最新版——swarm-yuan R155 运行时刷新（R154 读数 8 小时后的发版前补查：gstack v1.106.5.0→v1.107.0.0 共 19 提交／295 文件，graphify 0.9.126／claude-mem 17.2.1／impeccable cli-v4.13.2／claude-code 2.1.336） | 源码级 | swarm-yuan | 1/0/6/4/9 | 1/1/1 | 有 | `docs/superpowers/specs/2026-12-04-swarm-yuan-r155-runtime-refresh.md` | 2027-01-07 |
| L037 | 2026-12-04 | 用户令「合入main 清理无用分支，更新并发版」（当日 11:25 重申）——swarm-yuan R156 运行时刷新（v1.0.25-overlay 打包前第二次补查：R155 读数 2 小时 45 分钟后 claude-mem 17.2.1→17.2.2、codex-cli rust-v0.173.0→rust-v0.174.0） | 源码级 | swarm-yuan | 0/0/5/2/27 | 0/0/0 | 无 | `docs/superpowers/specs/2026-12-04-swarm-yuan-r156-runtime-refresh.md` | 2027-01-04 |
| L038 | 2026-12-06 | 用户令「更新整体设计文档及手册、全流程推演方案及推演程序，更新组件台账，更新hermes agent（包含本地的变更修改内容）teams profile及工具，合入main 清理无用分析，发版并发布github及modelscope」＋四项裁决（studio 升 v0.8.39、回植路由内宿主独有改动、清理语料、不碰宿主）＋两次追加「swarm yuan skill调研吸收的上游台账也更新到最新版，并消化吸收差异优势」「AIStudio、swarm yuan skill的所有调研基线及运行时依赖，都更新到最新版」＋两次点名补漏（Ycode 借鉴的编码工具、swarm-yuan 技能包与 hermes 第三方技术栈）——hermes-studio v0.8.36→v0.8.39 换血（14 枚补丁重锚＋新增 831 类型门禁修复，513 枚干跑零失败）＋全量调研基线九路源码级 delta 调研（pi-harness 锚后 611c／OpenExecutive 64c／LoopForge 149c·939 文件／Ycode 九开源工具 81 条增量＋五来源 14 条／技能包六条／台账余量九行轻量确认＋覆盖面审计 22 条未跟踪来源／shirudo 133c／rakazo v0.18→v0.20／archify 三方漂移）＋swarm-yuan R157 五行运行时刷新（claude-mem 17.2.4／ocr 1.14.9／ruflo 3.82.1／claude-code 2.1.337／graphify 0.9.127，吸收 ruflo #5233 写入回执原则）；九份报告存 `/Volumes/nvme2230/home-lab/aistudio-delta-evidence-20261206/<线名>/REPORT*.md` | 源码级 | AIStudio、hermes 智能体团队、swarm-yuan | 11/0/6/33/41 | 8/2/1 | 有 | `docs/superpowers/specs/2026-12-06-tech-ledger-refresh-studio-v0839.md` | 2027-01-06 |
| L039 | 2026-12-07 | 十篇微信公众号文章：《Craft Anything》《PStack 24 条原则》《Rakazo 架构与时序》《美团 AIDE》《harness-audit》《GUARD 解读》《CipherBridge》《货拉拉千人 AI Coding》《Formal Papers》《CyberEvolver 深度解读》（01、05 到 10 为新源；02、03、04 为 L034 同源，06 为 L026 同论文；原文、图片与一手核验材料存档 `~/.hermes/shared/research/20261207-ten-article-absorption/`） | 全文级 | AIStudio | 0/2/42/6/5 | 1/0/0 | 有 | `docs/superpowers/specs/2026-12-07-ten-article-absorption.md` | 2027-01-06 |
| L040 | 2026-12-07 | 四篇微信公众号文章：《AI OD：2027·人机协同系统·编制配置方法与算例》《Dave Ulrich：每个人都在误解 HR》《微软CEO纳德拉最新长文：智能有两大前沿》《一文拆解 Google People Analytics》（四篇均为新源；原文、图片与一手核验材料存档 `~/.hermes/shared/research/20261207-quad-article-absorption/`） | 全文级 | AIStudio | 3/1/12/3/6 | 3/0/0 | 无 | `docs/superpowers/specs/2026-12-07-outcome-eval-evidence-binding.md` | 2027-01-06 |
| L041 | 2026-12-08 | 微信《Anthropic 长文揭秘 FDE 企业 Agent 落地 13 步》（AGI Hunt，2026-12-07），Anthropic 一手原文《How Anthropic's engineers turn ideas into AI agents》（2026-12-07，Abby Sticha）全文编译，已回溯一手并逐条核对；26 条机制 1/8/8/6/0，批一（BPA 准入就绪三态＋该不该做成 Agent 问卷＋asIs/toBe 对照）与批二（合同验收线锁定联签、结算双签＋运营就绪、评测 rationale＋敏感数据约定＋留出集默认、单次成本告警）已落地；存档 `~/.hermes/shared/research/20261208-anthropic-fde-agent-to-prod/`） | 全文级 | AIStudio | 1/8/8/6/0 | 0/0/0 | 无 | `docs/superpowers/specs/2026-12-08-anthropic-fde-13steps-absorption.md` | 2027-01-07 |
| L042 | 2026-12-08 | 两篇微信公众号文章：《Claude-Code-Game-Studios…把整个工作室搬进了终端》（青鱼学AI，2026-11-09）、《3D可视化 + AI Vibe Coding…做一套互动教材有多酷？》（柳杉前端，2026-11-23），另核对四个开源仓（Donchitos/Claude-Code-Game-Studios v1.3.0、derekfuture/livebook、iamtechartist/every-joule-lesson1、z3Ra1n/every-joule-skill）与两个学习网站一手读数（两文均为新源；原文、图片、仓库浅克隆与一手核验材料存档 `~/.hermes/shared/research/20261208-family-teacher-content-quality-absorption/`；注：本轮原拟 L041，因与同日 FDE 批撞号退让改 L042） | 源码级 | hermes 智能体团队（家庭教师团队） | 10/2/3/2/3 | 5/7/0 | 无 | `docs/superpowers/specs/2026-12-08-family-teacher-content-quality-absorption.md` | 2027-01-06 |
| L043 | 2026-12-10 | 两篇微信公众号文章：《刚刚，MIT让数学证明神器Lean杀进物理学和工程学，AI机制组合迎来全新Scaling Law》（AI寒武纪，2026-12-09；是 MIT 论文 arXiv:2611.41809v1《FormalGen》的转述稿，已回溯论文全文与 lamm-mit/FormalGen 源码 84c9d2a，15 组说法里 11 组一致、3 组论文正文未找到、1 组措辞无一手依据）、《DeepAgent全链路架构一篇讲清》（学院派Neo，2026-10-26，十页图文帖；已回溯 langchain-ai/deepagents 源码 019342e，版本 0.7.48；LangChain 官方博文只取到摘要）；两文均为新源，32 条机制 0/1/21/8/2，落地一条收缩吸收（既有变异探针补「原件必绿、等价改写必绿」两类对照，5 例扩到 14 例；原文、图片、一手材料与核对表存档 `~/.hermes/shared/research/20261210-formalgen-deepagent-absorption/`） | 源码级 | AIStudio | 0/1/21/8/2 | 0/1/0 | 无 | `docs/superpowers/specs/2026-12-10-formalgen-deepagent-absorption.md` | 2027-01-09 |
| L044 | 2026-12-10 | 无新材料：L043 留下的 P164、P167 两项经用户裁决后的落地（用户 2026-12-10 选了落地这两项，P163 继续记档；L043 的接续轮）——独立验收报告新增「未能核验」判定且带它的报告不能完成、`na` 的说明写着没能核验即拒；测试文件的 `.only`、`.skip`、`.todo` 纳入未完成用例审计 | 不适用 | AIStudio | 1/1/0/0/0 | 0/2/0 | 有 | `docs/superpowers/specs/2026-12-10-l043-rulings-followup-absorption.md` | 2027-01-09 |
| L045 | 2026-12-11 | 上游版本差量十线（组件台账 58 线点名复测后九条 🔴 的源码级 delta＋studio 换血）：hermes-studio v0.8.39→v0.8.40（4c/52 文件，基线换血随批）；semantica v0.8.0 安全版（7 GHSA＋Python 3.11.5+，升级门重裁＝维持停、理由改写为 pillow 共享载体红线＋仓内桥接断链）；OpenExecutive v0.8.3+v0.8.4（45c）；LoopForge v0.4.5（54c）；HelixHarness 73c；x402 49c（npm/PyPI 零发版）；shirudo 51c；pi-harness v1.9.0（1030c，p4 角色模型重构）；Sage 27c；MiniMax Code v0.8.5。九线报告存 `/Volumes/nvme2230/home-lab/aistudio-delta-evidence-20261211/`。落地三件：push 前脏文件检测（LoopForge c601400）、审批指定确认人服务端强制（LoopForge 4405099）、claim-check 判例 v1.5.0（OpenExecutive #1248/#1237）；必吸收级挂卡 11 条进表二（P172-P184） | 源码级 | AIStudio、swarm-yuan、hermes 智能体团队 | 15/8/21/74/93 | 1/2/0 | 有 | `docs/superpowers/specs/2026-12-11-tech-ledger-refresh-studio-v0840.md` | 2027-03-11 |
| L046 | 2026-12-11 | hermes-agent v1.0.0→v1.0.1 上游版本差量（用户令「升级 hermes agent 到 1.0.1 版本」；releases/latest `1432f26bd6`，1545 提交/3044 文件 +143,078/−41,776；上游自称补丁版，完整发布说明待 v1.1.0；一手材料：上游标签对象、`git diff --name-status` 与发布说明原文，存档 `/Users/cuishi/lab-migration-20261211/`）。随批：基线整树替换、121 枚 agent 面补丁重锚（119 直放、595/707 两枚三方差分移植）、team 载体链进 v1.0.1-team.1。裁决：吸收 2（认领预启动托管实例——补丁 470 目标文件上游改过且直接落位；TUI 网关会话读取提速——本仓补丁目标零命中，随基线取得）、等效印证 1（MCP 安装统一——本仓文档写的 `hermes mcp add` 在新基线仍在）、记档待定 1（`gateway.api_port`，P189）、不吸收 4（更新通道选择器与桌面迁移、设置页与侧栏、插件安装器同意审查、llama.cpp 按需安装、文档站重建与 dompurify——均为本仓不经上游通道部署的面，归并为四项）。另跟进一处文档漂移：`hermes-desktop-plugins` 技能 1.0.1，指向上游插件 SDK 指南的路径随文档站迁址 | 源码级 | AIStudio、hermes 智能体团队 | 2/0/1/1/4 | 0/2/0 | 有 | `docs/superpowers/specs/2026-12-11-vendor-upgrade-agent-v1001.md` | 2027-03-12 |
| L047 | 2026-12-12 | 上游版本差量双基线同步（用户令「hermes agent 升级到1.0.2了，完成同步升级（宿主机已完成升级）」；ekko-studio 按更新轮默认范围同批带上）：hermes-agent v1.0.1→v1.0.2（releases/latest `750c82d8c6`，57 提交/106 文件 +4,562/−633，新增 11、修改 95；上游再次把完整发布说明推到 v1.1.0）；ekko-studio v0.8.40→v0.8.41（releases/latest `8e05bf03e`，11 提交/75 文件 +2,756/−288）。一手材料：两份发布说明原文、标签对象、`git diff --name-status`，存档 `/Users/cuishi/lab-migration-20261211/`。随批：两条基线整树替换；agent 面 121 枚补丁直接落位；studio 面 393 枚补丁整条变基重锚（042、812 两处手解，57 枚重生成，零退役）；上游新增三条接口进登记；team 载体链进 v1.0.2-team.1、驾驶舱进 0.8.41-studio.1。裁决：吸收 9（Person 侧栏按项目分组 Bot #3998、空闲 Bot 挪项目 #4002、手机 App 凭证过期自动续连 #3994、直连重试与 VPN 网卡选择 #4003、桌面端新窗口工具栏恢复 #3995、MiniMax M4 预设 #3989、模型列表通告上下文长度 #3986、同步时保留供应商自定义选项 #4001 并与补丁 812 合流、CLI 回答换行默认值 `answer_wrap: word`），记档待定 1（app 连接令牌刷新端点的凭据有效期语义，P190），不吸收 3（hermes-agent 桌面版安装包与四处修复、备份与导入、Nix 容器模式——均为本仓不经上游通道使用的面）。另订正五处存量漂移：设计正本 §5.4 基线表 hermes-agent 行、数字总账 §C 表四行、团队中文说明的 yuan 版本、发布清单的基线说明与驾驶舱现行线说明 | 源码级 | AIStudio、hermes 智能体团队 | 9/0/0/1/3 | 0/9/0 | 有 | `docs/superpowers/specs/2026-12-12-vendor-upgrade-agent-v1002-studio-v0841.md` | 2027-03-12 |
| L048 | 2026-12-14 | 上游版本差量双基线＋七线组件增量（用户令「更新所有台账清单到最新版，完成升级」＋追加「swarm yuan 的运行时依赖和上游组件清单也一起更新下」）：hermes-agent v1.0.2→v1.0.3（releases/latest `0d1146454c`，1687 提交/2366 文件 +133,324/−28,734；上游把 goals.py 拆 `hermes_cli/goals/` 包、file_tools.py 拆 `tools/builtin/files/` 包）；ekko-studio v0.8.41→v0.8.44（`e2e613327`＝main 头，25 提交/202 文件；releases/latest v0.8.43 系发布页滞后）。一手材料：七路 delta 报告（pi-harness/DSH/OpenExecutive/HelixHarness/shirudo/x402/AgentENV，存档 `/Volumes/nvme2230/home-lab/aistudio-delta-evidence-20261214/`）、gh api/npm/PyPI 当日实测、两份上游树对象标识对账。随批：两条基线整树替换＋「仅上游有」9 件补录；studio 12 枚补丁重锚（070/650/702 同文件 remote→studio 页签改名三连、473 locale 六处含 ultra 块摘除与 refresh 防重复键、640 私网预检、812 parseProfileYaml 改形）；agent 面 5 枚迁址（498/499/696 迁 goals/manager.py，613 迁 files/tool.py）＋117/534 重锚；终态 533/0＋noop 二连；载体链 v1.0.3-team.1＋0.8.44-studio.1；swarm-yuan R159 十三行进位（v2.107.5）。裁决：必吸收 7（shirudo 强制面失守可见性三件套判例、shirudo 失败分类三态判例、DSH 0.3.0 升级门=停＋engines 前提回填、DSH 本机 --profile tui 错位回填、x402 版本注记刷新＋P187 关闭、x402 clearing scheme 条款行——settlement_pending 凭据为离线 digest、x402 P175-P177 收口改写为发版态参考——上游已自行落地并发版），可选/记档共 20（各线报告裁决矩阵），不吸收 5 组；台账判级升 🔴 3（DSH/AgentENV/pi-harness）、降 5（HelixHarness/OpenExecutive→🟢，Kimi/multica/MiniMax→🟡）；勘误 #31 八条 | 源码级 | AIStudio、hermes 智能体团队、swarm-yuan | 7/0/20/0/5 | 0/7/0 | 有 | `docs/superpowers/specs/2026-12-14-tech-ledger-refresh-studio-v0844-agent-v103.md` | 2027-03-14 |
| L049 | 2026-12-16 | hermes-agent v1.0.4→v1.0.5 上游版本差量（用户令「更新hermes agent 到1.0.5」；releases/latest `e84079c395`，1498 提交/1694 文件 +67,467/−12,060，358 个合并请求；上游仍把完整发布说明推到 v1.1.0）。一手材料：上游标签对象、`git diff --name-status`、发布页原文；差量报告、变基日志、红集日志存档 `/Volumes/nvme2230/home-lab/agent-v1005-port/`。随批：基线整树替换（入库子树 `274e3f1e9`＝`v1.0.5^{tree}`）；121 枚补丁整条变基，仅 741 一处冲突（上游删除 `_call_spawn_fn`），24 枚重生成；补丁自带测试红集由 39 条清到 0，查出三处真缺口——828 的存储层两段在 2026-12-14 重锚时丢失、786 与 788 取会话库的入口随上游拆包失效，另有 534 导入上游已删的 `_as_bool`；runtime 覆盖层 18 个差异件对齐到新重放态。载体链 v1.0.5-team.1。裁决：吸收 2（上游的布尔解析收拢与死代码清理两项改动落到补丁 534 与 741）、等效印证 2（派发上限统一、存活探测收编，本仓补丁互补不改）、记档待定 8（差量三条，加上本轮验证查出的待裁决事项五条 P194 至 P198）、不吸收 3 | 源码级 | AIStudio | 2/0/2/8/3 | 0/0/2 | 无 | `docs/superpowers/specs/2026-12-16-vendor-upgrade-agent-v1005.md` | 2027-03-16 |
| L050 | 2026-12-17 | hermes-studio v0.8.44→v0.8.46 上游版本差量＋技术组件台账全行复测＋四线组件增量（用户令「更新所有台账清单的组件等到最新版」；ekko-studio v0.8.45（12-15）与 v0.8.46（12-16）两连发，`33d1940ce`＝main 头，16 提交/156 文件 +7,476/−1,260，零删除零改名；hermes-agent v1.0.5 与 zcode 4.2.0 上游无变化，宿主 ZCode 4.2.1 只重建词条快照）。一手材料：上游标签与发布页原文、`git diff --name-status`、五路台账实测（gh api/npm/PyPI/官方 changelog，报告存仓外 `/Volumes/nvme2230/home-lab/ledger-refresh-20261217/`）、编码工具域 14 行能力增量阅读、swarm-yuan 运行时注册表 R160 多通道查新。四条跨阈值组件线的差量调研（pi-harness 1279c／shirudo 175c／x402 31c／ARL-Next v1.6.0）派出后遇本机网络故障（2026-12-17 00:26 起域名解析不通、GitHub 不可达），差量报告未完成，本行没有这四线的裁决，待网络恢复后补记。随批：基线整树替换（入库子树 `fd9e79810`＝`v0.8.46^{tree}`）；394 枚补丁整条变基，停在 10 枚（12 个文件）逐个人工解，17 枚重生成，025 登录页整文件保留本仓版本；台账 65 行全量复测（判级升 🔴 3：ARL-Next／Kimi Code／multica；12-14 批漏改的 4 个判级单元补齐）、勘误 #32 十一条；swarm-yuan R160 七行进位（技能 v2.107.6）。裁决：必吸收 0。吸收 2（上游的消息队列安全插入接进补丁 313、515、766，批量归档接进补丁 115；成色机制，浮板未做浏览器走查列 P204）；记档待定 10（差量七条：登录页改版是否移植 P199、App 浏览器可访问本机任意回环端口的安全面 P200、Vite 8.3.7 未重装 P202、编码工具域可选项四条 P205 至 P208；实测与验证查出三条：本机工具落后 P201、补丁自带 studio 测试没有可跑入口 P203、消息队列浮板未做浏览器走查 P204），不吸收 8 组（随基线进位、本仓无需另做工作的上游新能力 2 组，编码工具域 6 组）；编码工具域既有五条吸收锚全部成立、无反转。swarm-yuan R160：吸收落地 0、等效印证 2、记档待定 2（记在技能轮记档）。台账判级升 🔴 3（ARL-Next、Kimi Code、multica），无降级 | 源码级 | AIStudio、hermes 智能体团队、swarm-yuan | 2/0/0/10/8 | 0/2/0 | 有 | `docs/superpowers/specs/2026-12-17-tech-ledger-refresh-studio-v0846.md` | 2027-03-17 |

## 二、记档待定

| 编号 | 提出处 | 事项 | 回看日 | 处置 |
|---|---|---|---|---|
| P001 | L008 | `ROUTING_MIN_RANK1` 初值 90，待对生成物实测后调整 | 2027-01-02 | 记档待定 |
| P002 | L009 | 上下文开销比的 token 口径（现为字符代理比值） | 2027-01-04 | 记档待定 |
| P003 | `docs/superpowers/specs/2026-10-19-harness2-improvement-workbench.md` | OO-Harness 的 base、specialized、router 骨架（首提于该正本第 322 行，2026-10-19；L010 二次挂账） | 2026-12-18 | 记档待定 |
| P004 | L013 | LLM 硬准入 | 2027-01-11 | 记档待定 |
| P005 | L013 | 手册批 5（资产登记册与 Agent Release） | 2027-01-11 | 记档待定 |
| P006 | L014 | `evaluateFourMode` 接入执行链 | 2027-01-15 | 记档待定 |
| P007 | L023 | 派单门是否也查户口（现只作准入门槛；已准入存量单元权限范围为空仍可接单）——规格「实施回填·未做」 | 2026-12-28 | 记档待定 |
| P008 | L023 | 第五级协作前提现为「任一判定通过的 AL5 配置」，按单元对应须改自治刻度配置模型 | 2026-12-28 | 记档待定 |
| P009 | L023 | 可靠性检验读数全仓无生产者（stabilityRetest 读数未接就绪度），该项恒为未知 | 2026-12-28 | 记档待定 |
| P010 | L023 | 三级风险档接执行层（三级只出计划不动手、二级结果复核后生效）＝报告方案 3 范围 | 2026-12-28 | 记档待定 |
| P011 | L023 | 后果自动判定（风险档由人选定，未做自动定级） | 2026-12-28 | 记档待定 |
| P012 | L023 | 存量已绑定且未声明类型的执行单元需补声明类型后方可继续接新派单（运营动作） | 2026-12-28 | 记档待定 |
| P137 | L015 | Agnes 快路径未经真实流量验证 | 2027-01-19 | 记档待定 |
| P138 | L015 | Agnes `TOOL_OUTCOME_UNKNOWN` 一次性许可 | 2027-01-19 | 记档待定 |
| P139 | L015 | Agnes 会话级插件 pinning | 2027-01-19 | 记档待定 |
| P140 | L018 | 可学习性奖励 `r=1−p` | 2027-01-22 | 记档待定 |
| P141 | L019 | zcode 4.0 能力吸收 P2（设计插件试用） | 2027-01-24 | 记档待定 |
| P142 | L017 | SIM 重建后的端到端验证 | 2027-01-20 | 记档待定 |
| P013 | `docs/superpowers/specs/2026-11-27-absorption-regime-unify.md` | hermes 侧技能 `fusion-evidence-commit-hygiene` 是否退役（入站引用 0 处） | 2026-12-27 | 记档待定 |
| P014 | `docs/superpowers/specs/2026-11-27-absorption-regime-unify.md` | hermes 侧技能 `kanban-heavy-fusion-playbook` 是否退役（入站引用 0 处） | 2026-12-27 | 记档待定 |
| P015 | `docs/superpowers/specs/2026-11-27-absorption-regime-unify.md` | hermes 侧技能 `delta-research-dispatch` 是否退役（入站引用 1 处） | 2026-12-27 | 记档待定 |
| P016 | `docs/superpowers/specs/2026-11-27-absorption-regime-unify.md` | hermes 侧技能 `fusion-field-to-skill-flywheel` 是否退役（入站引用 1 处） | 2026-12-27 | 记档待定 |
| P017 | `docs/superpowers/specs/2026-11-27-absorption-regime-unify.md` | hermes 侧技能 `incremental-repo-research` 是否退役（入站引用 1 处） | 2026-12-27 | 记档待定 |
| P018 | `docs/superpowers/specs/2026-11-27-absorption-regime-unify.md` | hermes 侧技能 `local-skill-fusion-routing` 是否退役（入站引用 1 处） | 2026-12-27 | 记档待定 |
| P019 | `docs/superpowers/specs/2026-11-27-absorption-regime-unify.md` | hermes 侧技能 `upstream-agent-skill-fusion` 是否退役（入站引用 1 处） | 2026-12-27 | 记档待定 |
| P020 | `docs/superpowers/specs/2026-11-27-absorption-regime-unify.md` | 附录 B（历史索引，自述目录数量不滚动维护）是否退役 | 2026-12-27 | 记档待定 |
| P021 | `docs/superpowers/specs/2026-11-27-absorption-regime-unify.md` | swarm-yuan 状态机归档阶段的提示仍指向已退役的 spec-archive 脚本（`skills/swarm-yuan/assets/state-machine.sh`）；随 swarm-yuan 下次发版删除该提示 | 2026-12-27 | 记档待定 |
| P022 | L025 | 自动化产出的刹车：建卡查重、队列水位、「本轮无事可做」结果（看板域只有派发去重；2026-11-28 读数＝标题归一后重复多出的卡 50/2748、未完成卡 68） | 2026-12-28 | 记档待定 |
| P023 | L025 | 流程节点打回携带产物并从指定节点重跑（图只有恢复、分叉、重放三个入口；首轮规格第 171 行已延后） | 2026-12-28 | 记档待定 |
| P024 | L025 | 评审与执行环节分别指定模型和执行器（流程图节点类型与评审策略配置都没有模型字段） | 2026-12-28 | 记档待定 |
| P025 | L025 | `custom/server/autosched/automation-schedule.ts` 的「到期自停＋无人值守授权」判定没有生产调用点：接线还是按域退役判据处理 | 2026-12-28 | 记档待定 |
| P026 | L025 | 「假重构改了行为」与安全类隐患两条审查机检 | 2026-12-28 | 记档待定 |
| P027 | L025 | 日常维护类定时任务：在途工作树巡检、补单测的存量基线、架构守护 | 2026-12-28 | 记档待定 |
| P028 | L025 | 定时任务的排班总览与单次执行成本读数 | 2026-12-28 | 记档待定 |
| P029 | L025 | 夜间循环按单一职责拆分（对象是 hermes 智能体团队，须在 `team/` 正本裁决） | 2026-12-28 | 记档待定 |
| P030 | L026 | 把「平均提升大于新伤害」做成晋级门（GUARD 的 Soft-HURT）——需先豁免 2026-11-01 机制扩展停止裁定；GUARD 自己的零遗忘在一个基准上靠拒绝更新达成，规格「调研轮裁决矩阵」 | 2026-12-28 | 记档待定 |
| P031 | L026 | 跨数据集、跨模型续跑的评测（SIM 的 CRSI 场景）——本仓没有这种场景与评测集，规格「调研轮裁决矩阵」 | 2026-12-28 | 记档待定 |
| P032 | L026 | 持续漂移评测（GUARD 的 Drift Gauntlet）——需要多条任务流的评测集，本仓只有同一面上的时间序列诊断，规格「调研轮裁决矩阵」 | 2026-12-28 | 记档待定 |
| P033 | L026 | 自动生成检查项（GUARD 4.1 节）——本仓原子断言由人写；自动判分相关性只有 0.37 到 0.43，缺实测，规格「调研轮裁决矩阵」 | 2026-12-28 | 记档待定 |
| P034 | L026 | 经验条目带被测模型标识（SIM 的评估来源）——运行目标有 model 字段但自动探测不填，要先确定模型标识从哪来，规格「调研轮裁决矩阵」 | 2026-12-28 | 记档待定 |
| P035 | L026 | 历史按根因归组（SIM 3.2 节）——可由探针的失败根因推导；等 L026 的预测与清单两项做完后看起草器是否需要，规格「调研轮裁决矩阵」 | 2026-12-28 | 记档待定 |
| P036 | L027 | DeepInfer 必吸收 M1：P1 技能节补「batch-invariant 平台可用性」一句，NPU assert 加 SM120 引擎拒绝（sm120_support.py:79-80）。2026-11-29 由 L028 执行：已补进归档技能副本 `deepseek-production-inference`（v1.1.0；技能不恢复，经 skill-recall 按需查阅） | 2026-12-13 | 吸收 |
| P037 | L027 | DeepInfer 必吸收 M2：P2 技能节补两条，草稿层独立 EPLB 调度与 Cake 权重 EPLB 原地搬移。2026-11-29 由 L028 执行：已补进归档技能副本（同 M1） | 2026-12-13 | 吸收 |
| P038 | L027 | DeepInfer 必吸收 M3：P12 技能节补 YOCO compact 量化收益与 MoE dispatch 调度开关。2026-11-29 由 L028 执行：已补进归档技能副本（同 M1） | 2026-12-13 | 吸收 |
| P039 | L027 | DeepInfer 必吸收 M4：O_TMPFILE 无名共享文件判例进工程判例库（rank0 创建、`/proc/<pid>/fd` 传递、每 rank 自己分片）。2026-11-29 由 L028 执行：已补进归档技能副本（同 M1） | 2026-12-13 | 吸收 |
| P040 | L027 | DeepInfer 必吸收 M5：核内 fail-closed 标志加下次调用清零加层级 OR 累积的延迟一步错误上报模式。2026-11-29 由 L028 执行：已补进归档技能副本（同 M1） | 2026-12-13 | 吸收 |
| P041 | L027 | SkillOpt 必吸收 A4：反馈短语整词匹配加否定屏蔽加弯引号归一（harvest.py:163-200，#457）；本仓代码里没有「从用户反馈短语判定成败」的通道，出现该类通道时落地 | 2026-12-29 | 记档待定 |
| P042 | L027 | SkillOpt 必吸收 A5：多话回复取第一个可解码 JSON（backend.py:364-377，#456）；`runtime/hermes_cli/goals.py:824-846` 近似等效，差别是取第一个花括号区间而不是第一个可解码值，首段截断时漏判；下次改该文件时带入按序扫描加 raw_decode | 2026-12-29 | 记档待定 |
| P043 | L027 | addyosmani/agent-skills 可选：技能自带脚本须从技能目录解析出绝对路径再执行（accessibility-engineering/SKILL.md:43）；skill-packaging 下次修订时并入 | 2026-12-29 | 记档待定 |
| P044 | L027 | addyosmani/agent-skills 可选：一次性夹具仓初始化即设 `core.hooksPath /dev/null`（run-evals.js:481-482）；评测 harness 建夹具仓时参照 | 2026-12-29 | 记档待定 |
| P045 | L027 | addyosmani/agent-skills 可选：示例代码只覆盖问题一半时显式标注「不完整示例」，函数名与覆盖面一致（hardening-patterns.md:132-133）；fusion-output-quality-gates 门 3 与门 5 同族，下次修订时并入 | 2026-12-29 | 记档待定 |
| P046 | L027 | Sage 可选：评分器隔离校验（3a9a6173f9）；触发条件是 R2 证据自动化落地评分器完整性检查 | 2026-12-29 | 记档待定 |
| P047 | L027 | Sage 可选：声明式策略清单扩展模式（e5ce5ea4e9）；触发条件是 R7 把 advisory 面扩为可执行面 | 2026-12-29 | 记档待定 |
| P048 | L027 | Sage 可选：MCP 工具目录 TTL 加 schema 拒绝触发刷新（1a9dbc42df）；触发条件是接入新的 MCP 工具目录消费方 | 2026-12-29 | 记档待定 |
| P049 | L027 | Sage 可选：框架阶段计时（cf1520c965）；触发条件是 evo 晨报需要框架开销证据 | 2026-12-29 | 记档待定 |
| P050 | L027 | os-taxonomy 可选 O1：curriculum-standards.json（2.9MB）与 curriculum-alignments.json 随附，5309 条课标对照；前提是重审「不随附」决策并加 ACARA、NCERT 归属话术 | 2026-12-29 | 记档待定 |
| P051 | L027 | os-taxonomy 可选 O2：taxonomy-curation 技能方法论，作 <private-domain> 自维护数据面的参照 | 2026-12-29 | 记档待定 |
| P052 | L027 | os-taxonomy 可选 O3：moment 契约与语音课设计参考，只读参照，不装运行时 | 2026-12-29 | 记档待定 |
| P053 | L027 | DeepInfer 可选 O1：NVML 设备序歧义判例；触发条件是重写任何用 NVML 枚举 GPU 的脚本 | 2026-12-29 | 记档待定 |
| P054 | L027 | DeepInfer 可选 O2：cvbench 缺源不计 0%，改用 missing_sources 字段；触发条件是评测 harness 聚合部分运行时 | 2026-12-29 | 记档待定 |
| P055 | L027 | DeepInfer 可选 O3：NcclEPBuffer 纯集合 EP drop-in；触发条件是启动无 RDMA 环境的 MoE 评测 | 2026-12-29 | 记档待定 |
| P056 | L027 | DeepInfer 可选 O4：能力表替代家族判断，不支持的族 fail-closed；触发条件是设计平台或 profile 判定层 | 2026-12-29 | 记档待定 |
| P057 | L027 | element-web 可选：重建参照静态构建到 v1.12.36，一次拿到 18 个安全修复；注意 #35885 删除口令备份恢复，存量口令备份用户升级后只能走 recovery key | 2026-12-29 | 记档待定 |
| P058 | L027 | element-web 可选：studio 侧 js-sdk 精确钉版，`vendor/hermes-studio/package.json` 的 `^41.8.0-rc.0` 是 RC 上的浮动范围 | 2026-12-29 | 记档待定 |
| P059 | L027 | element-web 可选：#35888 主题修复吸收评估；只有挂载面配置自定义主题时才相关，当前未配 | 2026-12-29 | 记档待定 |
| P060 | L027 | ARL-Next 可选 S3：静态 API 接口候选提取（f05d14dc，约 355 行加接线）；纯静态，无发包。2026-11-29 由 L028 执行落地（wih-secret-hunter 1.2.0，规则 api_endpoint 默认关闭，守门测试 26 例） | 2026-12-29 | 吸收 |
| P061 | L027 | ARL-Next 可选 S4：同源 API 可达性探测（e51b3d8d，约 208 行加接线）；属主动发包，会把工具从只读变成有限主动，须用户裁决 | 2026-12-13 | 记档待定 |
| P062 | L027 | SkillOpt 可选 O1：配对 A/B evalkit，McNemar 检验加 bootstrap 加任务 id 配对强制（evalkit.py:165-313）；本集群样本量小，需先适配 | 2026-12-29 | 记档待定 |
| P063 | L027 | SkillOpt 可选 O2：纵向轨迹预算加解析重试（slow_update.py:116-146；#470）；编辑预算在上下文侧的对偶 | 2026-12-29 | 记档待定 |
| P064 | L027 | SkillOpt 可选 O3：任务输出契约注入，防学到评测器无法兑现的规则（backend.py:380-414） | 2026-12-29 | 记档待定 |
| P065 | L027 | SkillOpt 可选 O4：自噬过滤，生产者标记加 agent-session 标记（harvest.py:340-365；#310）；扩展 hindsight 或 journal 挖掘时升必 | 2026-12-29 | 记档待定 |
| P066 | L027 | SkillOpt 可选 O5：门指标归一 hard、soft、mixed 加语义密度加成（evaluation/gate.py:46-137；#357） | 2026-12-29 | 记档待定 |
| P067 | L027 | SkillOpt 可选 O6：handoff 后端，免 API key，退出码 3 无状态续接（CHANGELOG.md:109-117）；与 free-window-nightly-pipeline 思路互通 | 2026-12-29 | 记档待定 |
| P068 | L027 | SkillOpt 可选 O7：held-out 内容孪生泄漏拦截（a7beb23e0）；本仓留出集以题号管理，暂无对应物 | 2026-12-29 | 记档待定 |
| P069 | L027 | OpenSecurity 可选 K1：质量门验证器三原则，阈值按实测基线校准 | 2026-12-29 | 记档待定 |
| P070 | L027 | OpenSecurity 可选 K2：macOS arm64 环境引导三则（ffmpeg 等 darwin-arm64 发行件改走 GitHub Release） | 2026-12-29 | 记档待定 |
| P071 | L027 | OpenSecurity 可选 K3：soundfile 依赖钉扎事故链，venv 混入旧版包 | 2026-12-29 | 记档待定 |
| P072 | L027 | OpenSecurity 可选 K4：binary 域增量两条，`decompile_all` 批量反编译策略与「信号驱动 VM」识别特征 | 2026-12-29 | 记档待定 |
| P073 | L027 | OpenSecurity 可选 K5：跨机一致性四则，代码指纹用内容哈希与相对路径哈希，mtime 跨机必不同 | 2026-12-29 | 记档待定 |
| P074 | L027 | OpenExecutive 可选 O1：真实点击信任边界——页面脚本合成的点击无效，点击前重查页面身份与按钮位置，上下文三重匹配（#1006、#1019、#1021）；浏览器自动化与 computer-use 技能做防误点、防双发时参照 | 2026-12-29 | 记档待定 |
| P075 | L027 | OpenExecutive 可选 O2：调度 fail-closed——run 自己的判断不能撤掉人要的提醒，「看起来做完了仍发送并说明」，人最后说的算（#983）；kanban cron 与夜间 loop 的「任务自判已完成」防线 | 2026-12-29 | 记档待定 |
| P076 | L027 | OpenExecutive 可选 O3：工具结果语言分层——写给模型的话不得进入人读的面（take_the_lead.py:4145、:4201，#1037）；worker 汇报与 kanban comment 混入给 agent 的指令语时 | 2026-12-29 | 记档待定 |
| P077 | L027 | OpenExecutive 可选 O4：thought_signature 跨模型会话迁移——历史里别家模型的无签名调用用官方 placeholder 补齐（vendors.py:31、:139-147，#998）；cc-switch 故障切换与 MoA 槽位切换的会话兼容，provider 侧有官方等价物时才适用 | 2026-12-29 | 记档待定 |
| P078 | L027 | OpenExecutive 可选 O5：按事不按词去重加分窗读——记主意不记措辞，清单类读取在条数上限处分窗（take_on.py:27-30，#1046）；建议与卡去重、read_file 分页与 API 列表上限 | 2026-12-29 | 记档待定 |
| P079 | L027 | OpenExecutive 必吸收 M4 的 yaml 落点：`team/shared/decision-tiers.yaml` 增理由冲突消解——多理由取等待面更宽者、中间档只对显式白名单理由等待、先问后读次序跟踪（levels.py:101、:226-273、:343-358）；该文件按 change_rule 只由 platform 域以提案修改，须向 platform-ontology-curator 提案。提案已于 2026-11-29 递交 platform 看板卡 <card-id>（执行人 platform-ontology-curator），等维护角色处理 | 2026-12-13 | 记档待定 |
| P080 | L027 | pi-harness 可选 O1：chord 对象级准入（admit/denied/revocation，slices/04-admission.md:3-8）；子代理与工具网关参照。基线「无对应面」判定改「有部分对应面、观察」 | 2026-12-29 | 记档待定 |
| P081 | L027 | pi-harness 可选 O2：waker 有界唤醒（AT_ONCE=4）加孤儿清扫逐项报告（waker.ts:16-17、sweep.ts:1-7）；dispatcher 派工风暴与孤儿 workspace 清理对照，已有 kanban-batch-closeout 作回归对照 | 2026-12-29 | 记档待定 |
| P082 | L027 | pi-harness 可选 O3：发布目录兼容最低客户端版本纪律（catalog/README.md:45-51）；profile 配置分发与技能分发的向前兼容检查 | 2026-12-29 | 记档待定 |
| P083 | L027 | pi-harness 可选 O4：crash log 写失败不得吞原始错误（tui-main-screen.ts:533-539）；诊断工具通用纪律 | 2026-12-29 | 记档待定 |
| P084 | L027 | pi-harness 可选 O5：答案对象不可变加只通知变化（access.ts:6-8、answer.ts:1-3）；Gateway 事件流增量通知语义 | 2026-12-29 | 记档待定 |
| P085 | L027 | pi-harness 观察：VIRTUAL_MODULES 之下新增的虚拟模型注册（loader.ts:514-527）单独观察，不改变整包不吸收判定（报告 §6 X4） | 2026-12-29 | 记档待定 |
| P086 | L029 | 循环任务的小批试点与前几次运行观察期：新自动流程先跑有限样本，确认完成判定、自检、边界、预算和人工审批稳定后再扩大；与 P025 的排班授权判定分开设计 | 2027-01-01 | 记档待定 |
| P087 | L030 | FDE 能力成熟度模型 210 条能力要求逐条对账；公告只含 5 域、18 项与 L1–L5 公开定义，正式全文未取得，取得后另建来源版本，不改写公告版历史自评 | 2026-12-16 | 记档待定 |
| P088 | L031 | 持久化浏览器 Profile（按 Bot 隔离登录态）：文章用它保留登录态；本仓无多账号浏览器自动化场景，先记档，触发条件＝真做多账号浏览器自动化时再评估 | 2027-01-01 | 记档待定 |
| P089 | L032 | 平台能力持续评测（操作准确率与读数准确率）：文章给移动端约 93% 操作准确率，但本仓无真实平台与源数据基准；取得可对照的平台读数后另立评测维度，不先用工具成功率冒充 | 2027-01-01 | 记档待定 |
| P090 | L032 | 移动端结构化验证（控件树/网络/日志/Mock/切账号切环境）：CUA 仅桌面三平台，`mobile-app` 契约要求的运行证据无生产者；有 Android/iOS 设备与待装 App 后按 runtime-verify 注册表补 | 2027-01-01 | 记档待定 |
| P091 | L032 | 云真机与即开即用模拟器等设备供给面：文章把它作为反馈闭环高频转起来的前提；本仓单机桌面形态，需单独评审设备供给与隔离 | 2027-01-01 | 记档待定 |
| P092 | L032 | 跨领域任务的专家校准路由：任务域×属主能力的对照数据不存在，先不造规则；等 expertise 证据面覆盖真实评审后再议 | 2027-01-01 | 记档待定 |
| P093 | L032 | 下一代模型测试作为机制取舍的复核触发：本仓无单一模型版本源，加字段也没有机检判定器；等模型路由/版本登记面收敛后再设计 | 2027-01-01 | 记档待定 |
| P094 | L033 | 云端无状态 Agent Loop＋daemon 的 7×24 在线：首轮授权边界是选中会话后显式分析，已有 loop-graph 事件日志与检查点可复用；回看是否存在确需跨机器长时运行且现有承载不足的任务 | 2026-12-30 | 记档待定 |
| P095 | L034 | 生成后独立自审＋检出率：外部门禁与完成回执已有，但“生成后 agent 自审一轮”没有合同字段与真实 findings 数据；等自审成为 loop 合同的一部分再落（规格 D4） | 2027-01-03 | 记档待定 |
| P096 | L034 | 知识语义层三分类（资产知识/业务实体/显式映射）＋域级 tags/排除/召回：已有域登记、板 KG、FIBO「概念→载体」注册表与指标字典，但只有 pay 域有业务本体；真实消费方是需求影响推演（requirement-impact），它要的是「实体→代码资产/契约」映射；等推演的实体命中需要给出代码落点，data 域另按 metric-dictionary 自带判据（指标数 >100 或 ≥2 个独立消费端）走（规格 D4/D7） | 2027-01-03 | 记档待定 |
| P097 | L034 | LLM Wiki/资产白皮书编译：知识候选链已有，编译与审核负责人未接线；等候选链稳定输入且有人审 owner（规格 D4） | 2027-01-03 | 记档待定 |
| P098 | L034 | 知识采纳/纠错回灌与召回准确率：经验面有 probation/effect，知识面只有写入评审，无 precision/recall 基线；等知识候选出现采纳/纠错读数（规格 D4） | 2027-01-03 | 记档待定 |
| P099 | L034 | L3 线上 badcase 自动挖掘：人触发的候选发现已收缩吸收（`custom/server/friction/discovery.ts`，四个确定性信号，零模型零写盘；实施规格 2026-12-03-dispatch-origin-friction-discovery-impl.md）；剩余为定时任务形态与复核接多裁判，等用户裁决允许一个不调模型的只读调度器存在（L033 §2「无 cron」边界修订）（规格 D4/D8） | 2027-01-03 | 记档待定 |
| P100 | L034 | 跨域数据总线：四本分域账各自 append-only（govbus 环形 2000 条、execution-records 14 天有损），`config/execution-contract.json` 的 10 类统一事件只有名字校验没有生产者；等出现一个具体问题需要同时看会话、工具调用、审批与交付记录才能回答；会话标识映射经采集订正为只有契约常量、无存储无写路径（`executioncontract/index.ts:34-37`；`gateway/session_identity.py` 是同名异义的路由身份），投影只能以 runId 与派发账本 sessionId＋commandId 为连接键（规格 D4/D8） | 2027-01-03 | 记档待定 |
| P101 | L034 | 触发统一＋命令/应用 watch：上游 `docs/routines.md` 现为六类（schedule/change-watch/webhook/git event/email/Slack message），文章称五类已过期；automations 已有 file/kanban/git/webhook，缺命令/应用 watch、邮件与 Slack 触发、同定时器串行化与统一运行账；等 automations 授权判定接入生产调用（P025 收口）（规格 D4/D7）；12-06 rakazo 增补：schedule_update 新增 promptEdits 增量写语义（1e9b9d61e，#6872），L034 routines 六类读数复核为零 diff 无需改 | 2027-01-03 | 记档待定 |
| P102 | L034 | 统一权限降权链：zcode 派发链的来源维已收缩吸收（`custom/server/zcode/dispatch-origin.ts`，external_text 起的派发不得以 yolo 建会话；实施规格 2026-12-03-dispatch-origin-friction-discovery-impl.md）；剩余为 hermes 网关会话的来源维、审批收件箱按来源收紧、guarded 下 shell/write_file/network 仍放行的残留，等派发 run 首次获得写记忆、技能或例行的能力（规格 D4/D8）；12-06 rakazo 增补：源会话授权失效显式报错（2ea8dbe65）、外部凭证网关密码不进模型（v0.19.0）两个参照 | 2027-01-03 | 记档待定 |
| P103 | L034 | 多 Bot 群聊 @all/bot 私聊/first responder：Matrix @mention/@squad 已有，上游 Bot Mode 有但未接 AIStudio；等多 Bot 群聊成为产品面需求（规格 D4） | 2027-01-03 | 记档待定 |
| P104 | L034 | Page 可分享链接：Ekko 持久界面与 GenUI 全屏已有，现有分享是会话导出；等出现对外分享交付物需求（规格 D4） | 2027-01-03 | 记档待定 |
| P105 | L035 | pi 政策选项两件（待用户裁决）：⑧会话崩溃后不自动重启、停失败态直到显式 retry（p4 README:55-57）——与本集群现行「崩溃自动重试」方向相反；⑨owner 不豁免与权限蕴含闭包（rules.ts:9-10、29451f73bc）——是否适用于 root／管理员 profile | 2027-01-06 | 记档待定 |
| P106 | L035 | pi 变异检查运行器（每规则配「撤销该规则」变异，caught/SURVIVED/ELSEWHERE 输出，78a21994ac 25 规则 25 捕获；apps/p4/test/mutate.ts:1-9）——与本仓「变异探针验证守门测试有效性」同向；触发＝下次守门测试变异验证专项，作工具参照 | 2027-01-06 | 记档待定 |
| P107 | L035 | pi 测试等待不自带超时＋性能守卫用计数（chord 删 154 处逐用例超时、负载 30-40 全绿，89eafeb87b；计时断言改计数 bfc56e58cf）——AGENTS.md 工作规则第 4 条旁注候选；触发＝下次测试稳定性／回归超时分诊批（12-03 13:53 宿主负载尖峰即同类场景） | 2027-01-06 | 记档待定 |
| P108 | L035 | pi 密钥保险库三原则（密文归属绑定认证／密钥放备份之外／插件只持不透明令牌，apps/p3/plugins/secrets/）＋同主机 cookie 隔离（浏览器按主机隔离 cookie，p4 因此弃用）——触发＝先核对集群凭据存放面与网关／profile 分发的 cookie 使用面 | 2027-01-06 | 记档待定 |
| P109 | L035 | pi 其余可选六件（各随对应批）：热更新逐插件回退与闭包规则、变更发现三纪律（apply 前按内容比对＝本仓「开工先查漂移」补第三条「读不到不算不存在并上报」）、崩溃日志只记类型与位置不记登录地址（与 AIStudio 规则 6 互为印证）、派生状态由提交保持最新（11-29 O5 升级形态）、扩展登记子代理模型用量（R143 主题对照注记）、邀请链接补四句（写入当时检查/全有或全无/行为归属/原子花费；<card-id> 落地后追加） | 2027-01-06 | 记档待定 |
| P110 | L035 | pi 语义 6（判定与写入同一决定）的本侧执行层核查：pi 报告自述「本卡只读、未读 hermes kanban 实现」——**已核查（2026-12-03 晚，编排会话直读 vendor/hermes-agent/hermes_cli/kanban_db.py）**：满足——complete_task 判定全部在 write_txn 内重读重检（父卡重开竞态显式 re-check）、UPDATE 自带状态守卫与 `AND current_run_id = ?` 归属 CAS、rowcount!=1 即拒（kanban_db.py:2599-2668），claim_task 同构 CAS（:2090-2100），文件头自述「WAL + BEGIN IMMEDIATE + compare-and-swap」（:10）；`force=True` 是显式人工旁路不属违反；本侧 kanban 无主体级 tick 权限面（判定对象是 claim 归属与状态机），语义 1-5 在 kanban 无对应执行面。执行层零改动 | 2027-01-06 | 等效印证 |
| P111 | L035 | OpenExecutive 可选六件（落点已写明，触发＝下次修订对应技能时带入）：O1'' 自回声抑制八条件→prompt-injection-guard、O2'' 上下文手术四则→long-session-hygiene＋cc-switch-failover-ops、O3'' 无人值守思考档位→nightly-loop-ops、O4'' 自主率口径→operational-status-reporting、O5'' 替换前留旧副本→research-ledger-reconciliation、O6'' 给模型的三条措辞纪律→delegation-brief-format | 2027-01-06 | 记档待定 |
| P112 | L035 | OpenExecutive O7'' 新依赖发布冷却 5 天再升级（上游 dependabot.yml:8-11、#1091）——与台账「刷新到最新版」口径相抵，原挂起待用户裁决；**2026-12-06 裁决为不吸收**（用户令全做后由执行会话裁定，可推翻）。依据：与用户 2026-12-06 明令「所有调研基线及运行时依赖都更新到最新版」直接相抵；防刚发布的恶意版本这一意图，由每轮更新轮既有的依赖审计与锁文件校验承担 | 2027-01-06 | 不吸收 |
| P113 | L035 | Sage 可选五件（条件触发）：遗忘屏障跨算法版本（触发＝R8 批量退役落地）、按需投影读取与修订绑定投影自修复（触发＝R11 store 迁 SQLite 后冷恢复性能）、审批回复乐观并发与决策白名单（触发＝R7 复用审批收件箱）、按需工具发现用于技能面、后代判定点一次改齐（新增派生运行类别时） | 2027-01-06 | 记档待定 |
| P114 | L035 | x402 可选六件（触发＝接入 x402 或 pay 矩阵下次刷新）：W4 补 structuredContent 三语言透传锚点、§6.1 结算失败处理参照（handler 先跑/结算失败丢头/204 已结算不改 402）、金额与状态码清单补遗、Hedera transferExecutor 托管付款模型存档、batch-settlement SDK 破坏性变更迁移清单、Java SDK 判读改「低频维护」 | 2027-01-06 | 记档待定 |
| P115 | L035 | x402 exact 多收款方拆分是否登记 EVENTS 并出 48h 评估——破「三轮 delta 只进矩阵」先例（EVENTS.md 零 GHSA 命中），原挂起待用户裁决；**2026-12-06 裁决为不登记**（用户令全做后由执行会话裁定，可推翻）。依据：本仓未接入 x402，没有在役暴露面；EVENTS 的登记门槛是安全公告类；该功能差异已记入矩阵，接入 x402 时再按 P114 的触发条件评估 | 2027-01-06 | 不吸收 |
| P116 | L035 | swarm-yuan R153 记档三件：令牌不上命令行在 hermes 团队正本与推演设施的清理（testing-api-security-with-owasp-top-10 三处示例／三 profile SOUL.md 示例／simharness aipay-scenario.sh 三处回环调用，触发＝下次修订这些文件或单派轻卡）、gstack auto_escalate 升档策略（触发＝模型路由收敛 P093 后评估；2026-12-04 R154 复核：上游 #5028（`3d435525a`）已把默认改为关闭，评估时按其后语义读）、openspec 2.3.0 生命周期动作接线（触发＝出现 openspec change 流程驱动的项目） | 2027-01-06 | 记档待定 |
| P117 | L035 | addyosmani 可选四件（触发＝下次修订对应技能时带入）：drift check shallow 边界守卫（worker-completion-independence-verification :55 与 design-doc-sync-audit 对账脚本）、失败态也留证 status=error（agent-eval-system-design §8）、agent-first CLI 判据（orchestrator-cli-reference）、校验器报错带修法（acceptance-attribution 类报错文案） | 2027-01-06 | 记档待定 |
| P118 | L035 | addyosmani「单技能安装自包含」原则（#670）——本侧 symlink 制＋五层对账（skill-fleet-consistency-audit）等效维持；触发＝出现「技能单发外发」需求时再评估该机制 | 2027-01-06 | 记档待定 |
| P119 | L036 | 生成器改写守卫升级为「干净且已跟踪才自动改写」（gstack v1.107.0.0 #5015 `ship/sections/tests.md:175`：文件存在、非符号链接、已跟踪、工作树无改动，四项全真才改）；本技能 `_validate_generator_writes`（`scripts/generate-skill.sh:1456-1482`）现只拒符号链接。触发＝下次动 `--upgrade` 改写路径时 | 2027-01-07 | 记档待定 |
| P120 | L036 | 大 diff 正文不进内存（gstack #5038 `lib/diff-parts.ts:81-167`：输出直指私有文件描述符，按 1 MiB 定长块回调）；本技能门禁只捕获路径名与过滤后的行，属预防性规则。触发＝本技能脚本需要整份 `git diff` 正文时 | 2027-01-07 | 记档待定 |
| P121 | L036 | graphify 0.9.126「因邻居变化而重抽」（`graphify/extract.py:12988-12994`）对照本技能指纹局部更新只按文件自身内容判变化。触发＝指纹机制下次修订时评估依赖邻居失效 | 2027-01-07 | 记档待定 |
| P122 | L036 | gstack #5013 与 #5015 两件文本：JS 正则的 `.` 不匹配 `\r`，行切分须用 `\r?\n`（`lib/checks.ts:55`）；行为优先测试四条（`docs/test-value-bar.md:71-95`）可补进 `references/template-spec.md` 测试节。触发＝下次修订 template-spec 或建立语言陷阱清单时 | 2027-01-07 | 记档待定 |
| P123 | L037 | CI 动作钉到提交哈希（claude-mem v17.2.2 #6719：`.github/workflows/deploy-install-scripts.yml:24` 把 `amondnet/vercel-action` 钉到 40 位提交哈希并注释版本）；本仓三个工作流六处按大版本标签引用（`actions/cache@v4`、`actions/upload-artifact@v4`：`.github/workflows/product-tests.yml:49,54,79`、`regression-axes.yml:92,130`、`swarm-yuan.yml:41`）。触发＝下次改 CI 工作流时一并钉到提交哈希并加版本注释 | 2027-01-04 | 记档待定 |
| P124 | L037 | 第三方包的签名验证（codex 0.174.0 #63487、#63489：远端插件归档解包前先验摘要与签名）；本仓离线档与发布件只做摘要校验（`skills/swarm-yuan/scripts/make-offline-bundle.sh:285-286,312,651-653`），第三方源码包以 `scripts/src-pins.conf` 的提交哈希钉住；摘要防传输损坏，防不了镜像被整体替换。触发＝离线档要经不可信镜像分发时 | 2027-01-04 | 记档待定 |
| P125 | L038 | graphify 0.9.127 terse file:line 查询子命令族（def/callers/callees/chain/importers/tests/outline，PyPI 12-05T17:46Z，30 提交）；现有 deep 接线只调 `graphify update <path>`（precheck.sh graphify 构建触发），新子命令不破坏现有面；本机已升 0.9.127。触发＝探查类任务需要精确结构查询时直接用 terse 命令 | 2027-01-06 | 记档待定 |
| P126 | L038 | hooks `onFailure:"block"`（四家汇流：Qwen Code 0.29.4 #18975、Claude Code 2.1.328-330、codex 0.173.0 #62831、MiniMax PTC 面）——钩子失败即阻断工具调用的确定性执行层强制；zcode 引擎 hook 分派面需加失败返回值语义＋守门测试，属引擎语义变更，发版批内不做、须 fork 实物走查后落 zcode-patches | 2027-01-06 | 记档待定 |
| P127 | L038 | `~/.agents/skills` 跨工具技能根（Antigravity App 2.36.0＋CLI 1.5.16，`~/.gemini` 同名优先）——行业标准技能根收敛信号，与 zcode 补丁 009 技能根同面；代价＝技能聚合器加一根与同名优先规则，需实物走查同名解析行为 | 2027-01-06 | 记档待定 |
| P128 | L038 | Code Mode／PTC「模型写程序调工具」五家汇流（Claude Code 2.1.323、MiniMax 0.7.2 PTC beta、CodeBuddy `/tool-mode`、dsh PTC、codex code-mode）——引擎级立项非补丁可解；zcode node_repl 面（zcode-patches 003/004）是现成底子，立项时按五家语义取交集 | 2027-01-06 | 记档待定 |
| P129 | L038 | Claude Code 2.1.332 `PreSkillShellCommand` 技能内联 shell 加载时拦截 hook——技能供应链执行层闸门；zcode 技能加载目前无加载期执行点（技能是 markdown 指令，shell 经 Bash 权限门），无活洞属纵深防御，立项待需求 | 2027-01-06 | 记档待定 |
| P130 | L038 | CodeBuddy Git worktree 共享自动记忆（#197203，CHANGELOG.md:118，与 Kimi/qwen 三家汇流）——worktree 间共享会话记忆；本仓 worktree 隔离纪律相反（任务彼此隔离），立项需先裁决与仓规 §1 的边界 | 2027-01-06 | 记档待定 |
| P131 | L038 | 跨工具数据/配置导入汇流（Qoder 三家导入 0.6.2、mimo Claude 导入、Kimi /import-sessions 2.4.0、AGY 配置导入）——两种外来 transcript 格式解析器起步；触发＝出现真实迁移需求 | 2027-01-06 | 记档待定 |
| P132 | L038 | LoopForge 暂停×人工门禁竞态死锁修复（a5f00e5，`internal/repo/runs.go:1480` ParkRunForApproval(clearPause)＋`:2232` SettleRunPauseAtGate）——本仓看板人工门禁与暂停语义并存面（审批收件箱）对照自检；触发＝审批收件箱下次修订时跑一遍竞态用例 | 2027-01-06 | 记档待定 |
| P133 | L038 | LoopForge `runner_dispatch.go:778` 起 gateCommandInvocation 向门禁命令传责任用户 git token——与本仓「gate 不持密钥」设计相反，本仓更严维持；对照记档防将来误引入 | 2027-01-06 | 记档待定 |
| P134 | L038 | pi-harness p3 系整树退场改 p4（14a5a08fe，755 文件 −165,693 行）——kanban-crash-recovery 的必吸收④来源锚 RecoveryBudget.cs 已删（预算改共享窗口状态机「两次展示间一次恢复」），该技能的来源锚注需改写（ce949b2fe 起语义不变） | 2027-01-06 | 记档待定 |
| P135 | L038 | archify 三方漂移对账卡：仓内登记副本 2.16.0（含 Hermes 融合纪律 9 条，bin/ 未入库不可运行）、实装副本 ~/.zcode 与 ~/.agents 已 3.0.1 且融合纪律整体丢失、上游 v3.3.4（12-01，跨大位，MIT→Apache-2.0）；先裁决三方基线归属＋恢复融合纪律再谈升级，升级步含 Apache-2.0 法务口径 | 2027-01-06 | 记档待定 |
| P136 | L038 | x402 发版后修复清单增补：#4571 batch-settlement 不可认领通道隔离＋pending 提款拒绝（90 文件）、#4591 SVM spend controls 认 upto 默认资产、#3867 EVM upto ERC-3009 合约（19 文件）——12-03 矩阵「发版后修复」清单追加；npm/PyPI 未发版，在役 2.33.0 零影响 | 2027-01-06 | 记档待定 |
| P143 | L039 | 官方 `/claude-api harness-audit` 在本仓只读实跑一次，产出与规格 D3 的盘点对照。命令确在 Claude Code v2.1.335 的官方更新日志；按命令性质推断，实跑会把仓内规则、钩子与技能文本送到外部接口并消耗额度（该命令没有实际运行过，未实测），结果要人工复核。触发＝用户同意外发，或找到离线办法。2026-12-07 已执行：用户授权外发；命令按第 0 步「无 Claude 路由即停止」拒审本仓（主模型 aim、辅助 glm-5.3-flash），零发现，流程原文 205 行已解出存档，逐条对照落 `~/.hermes/shared/research/20261207-ten-article-absorption/evidence/harness-audit/run-20261207/COMPARISON.md` | 2027-01-06 | 吸收 |
| P144 | L039 | 六枚会改变行为但全仓没有测试的运行时补丁补行为测试：594 工具审计账本、595 用量异常监视、599 回合结束审计、610 短数字脱敏豁免、636 回合结束自动推送（`636-agent-turn-end-delivery-guard`；同号另有 `636-server-autosched-orgloop-routes`，不是这一枚）、725 聊天回合恢复。先例是只含测试的补丁 830。触发＝补丁通道空闲（在途加补丁任务不超过 1 个） | 2027-01-06 | 记档待定 |
| P145 | L039 | 规格使用打分回写与自动召回（货拉拉文：规格被召回后记录命中与误导，低命中进待修订，长期不命中下架）。本仓规格没有使用打分，吸收项只有回看日。触发＝规格开始被自动召回进编码上下文 | 2027-01-06 | 记档待定 |
| P146 | L039 | 首次正确率与 AI 代码占比读数（货拉拉文：只认合入主干的行，按任务算再加权）。本仓没有生产者，「一次通过率」只作为流程节点的指标目标名出现（`custom/server/bpa/bpa-seed.ts:32,35`）。触发＝账本能稳定取到「任务一次通过」与「合入行归属」 | 2027-01-06 | 记档待定 |
| P147 | L039 | 按任务步数分通道（货拉拉文配图：步数不超过 2、单文件、语义清晰走补全，其余走全流程留痕）。本仓没有按步数分通道的派发规则。触发＝有真实用量数据表明轻任务被过度流程化 | 2027-01-06 | 记档待定 |
| P148 | L039 | 常驻规则注入预算（货拉拉文配图：每加一条规范先答注入条件与命中率）。现状读数（2026-12-07）＝用户级规则 7,936 码点、项目规则 7,603、记忆索引 19,940，每会话固定加载约 35.5K 码点；没有证据说明这造成了伤害。触发＝出现会话早期被压缩或规则被截断的实测 | 2027-01-06 | 记档待定 |
| P149 | L039 | HarnessTax 论文（arXiv 2612.05657，伯克利，2026-12-03）做成裁决矩阵。全文已存档；摘要核对属实，三条带限定的原文结论：对固定模型，外壳对成功率影响很小、对成本影响大得多；以 Claude Fable 5 在 Terminal-Bench 4.0 上为例，Claude Code 的成本是 Pi 的 2.1 倍，成功率没有统计上可检出的差距；Codex 开子智能体后，在 Terminal-Bench 2.0 上成本增到 3.0 倍而成功率不升。触发＝与防御层消融评估一起做 | 2027-01-06 | 记档待定 |
| P150 | L039 | 宿主侧 2026-12-06 新建的技能 `agent-teams-fusion` 只在宿主（以实体目录传播到 56 个 profile 中的 37 个），仓内 `team/skills/devops/` 正本没有；其内容出自同批十篇，其中「减法体检」一段取自真伪混合的 harness-audit 文，技能里还留着「编造嫌疑：官方源零命中」一句，与本轮核对相反（命令在官方更新日志里，见 P143）。处置三选一（并入既有正本技能后退役、回灌为新技能、维持现状）由用户裁决；设计正本另有「同主题技能不超过 3 本」（`docs/DESIGN.md:1483`），融合类技能正本已有 18 本。2026-12-07 已执行：用户裁决「并入既有正本技能后退役」；逐条核对后四处并入正本（委派三问与原子 delta→delegation-brief-format 1.14.0、变更接纳三关→kanban-heavy-fusion-playbook 1.1.0、事实与推断分离→article-methodology-fusion 2.1.1、消融纪律→rules-effectiveness-audit 1.1.0），「编造嫌疑」句与四个待裁决 gap 不并入（前者与核实结论相反，后者总账已有对应行）；宿主副本同步后技能退役入档 | 2027-01-06 | 吸收 |
| P151 | L039 | 防御层逐件消融评估。先做没有本仓效力证据的四枚：默认迭代上限 753（来历是把三处矛盾的文案收敛成 200，见规格 `2026-11-05-ainative-absorption.md` D-5；上游的实际默认是不限）、失控守卫 401（吸收自 MiniMax 的 runaway-guard）、监管 457（吸收自 routa）、文件编辑颤振 759（AI Native 吸收批 T3）。做法按 Anthropic 工程博文，一次只移除一件并看对结果的影响；每枚给出保留、收紧或退役的裁决。触发＝有一次整档回归窗口，或立专门的效力评估批 | 2027-01-06 | 记档待定 |
| P152 | L040 | 真正的换模同卷执行器（sovereignty/economic test 的真执行面）：当前通用 Eval 只离线判分，本批只做证据绑定不做真换模。触发＝可信模型身份与成果绑定已落地（本批 L040），且使用者授权真实模型调用、费用与隔离执行；立项须冻结考卷、上下文、工具、预算、k 与裁判指纹 | 2027-01-06 | 记档待定 |
| P153 | L040 | 完整 TCoW／预期风险损失：本批只比较模型运行成本，真实人工分钟、返工关联与单次错误损失无生产者。触发＝存在真实人工工作分钟与错误损失数据，不再用墙钟或异常重试冒充 | 2027-01-06 | 记档待定 |
| P154 | L040 | Experience／Equity 维度：效果与效率有工程读数，体验与公平没有真实生产者。触发＝出现真实用户反馈、合法公平性评估数据及需要它们的具体决策问题；不造代理分数 | 2027-01-06 | 记档待定 |
| P155 | L041 | 技术×商业匹配度四象限（A04）：与 2026-11-28 D5 裁决「准入不打分、不加权、不排序」冲突，须先翻 D5 才能做。触发＝用户裁决可以打分 | 2027-01-07 | 记档待定 |
| P156 | L041 | 生产系统时段全量快照黄金集入口（A12）：现有生产 trace 回流一次一会话，无时段快照；生产数据快照须先落地敏感数据处理约定（本批已补 P158 的机制）。触发＝出现真实生产回流需求 | 2027-01-07 | 记档待定 |
| P157 | L041 | 评测专家审核界面改造（A13）：建集与发起运行现要粘贴 JSON，人工改判只收「是／否」无「本该怎么做」，纠正不产生新案例。触发＝评测域进入真实使用阶段（现 19 次运行全是内部校准） | 2027-01-07 | 记档待定 |
| P158 | L041 | 评分器按错误代价加权（A15）：断言无权重，无「漏报比误报严重」阈值；该权重在受监管语境才成立，本仓无受监管工作流。触发＝出现真实的高风险评测集 | 2027-01-07 | 记档待定 |
| P159 | L041 | 按用例验收标准生成发布核查清单（A18）：现有冒烟与验证器按仓内制品固定，非按验收标准生成；统一成生成器是中件。触发＝下一个发版批或出现第二个需逐项核查的制品；推演内影子对照（非同题同尺对打）随本项一并评估 | 2027-01-07 | 记档待定 |
| P160 | L042 | z3Ra1n/every-joule-skill 的 PolyForm-NC 1.0.0 引擎能否在家长陪同+限时场景下作为「家长陪同探究页」的生成器（引擎代码入本队家庭教师技能目录 `~/.hermes/skills/` 下，须注明来源与许可）。触发＝确认家庭内部非商业使用场景与许可兼容 | 2027-01-06 | 记档待定 |
| P161 | L042 | 教案渲染器的插图块已接通通道（image 块 + 生图技能 apikey-image-gen），但首次「真实生图嵌进教案」未跑——生图技能经 Web UI，需 Web UI 在线且有内容需求。触发＝有真实教案内容需求且 Web UI 可用 | 2027-01-06 | 记档待定 |
| P162 | L043 | `L0.acceptance-coverage` 执行器只查 coveredBy 非空（`custom/qgate/src/executors/scope.ts:146-150`），本仓验收登记的悬空路径由仓级守卫 `custom/__tests__/qgate-acceptance-registry.test.ts:15-33` 拦；执行器头注写「gateId 或命令」，守卫写「已存在文件或门 id」，两处口径不一。触发＝先裁定 coveredBy 的合法形态（文件路径、门 id、命令各怎么验），再把「可解析」下沉到执行器、守卫留作分发面校验 | 2027-01-09 | 记档待定 |
| P163 | L043 | 规格收据漂移默认只告警（`.swarm-yuan/hooks/precheck.conf:24`，`SPEC_RECEIPT_ENFORCE` 默认 warn），已合入的规格被改写后提交仍放行；2026-12-10 按收据算法复算，已绑定规格 405 份里 57 份内容与收据不符。改默认强拦须先给这 57 份立只许减的基线。触发＝用户裁决是否改默认档位（缺裁决人） | 2027-01-09 | 记档待定 |
| P164 | L043 | 测试文件的 `.only`、`.skip`、`.todo` 没有机械审计：断言在位守卫明写「不计入：.skip 与 .todo 的用例」（`custom/__tests__/test-assertion-presence.test.ts:10`），`vitest.config.ts` 未设 `allowOnly`；2026-12-10 实测四个测试面零处。做法＝扩既有守卫（`.only` 一律红，`.skip`、`.todo` 进只许减基线）。2026-12-10 由 L044 执行：已落地在断言在位守卫里，基线 `UNFINISHED_BASELINE` 初始为空；条件跳过不在审计内，见 P170（规格 `2026-12-10-l043-rulings-followup-absorption.md`） | 2027-01-09 | 收缩吸收 |
| P165 | L043 | 证明复用式的验证缓存（FormalGen：局部证书机械拼成链证书，59,653 条链免再搜索，论文 Results 节末段）。本仓补丁换血全量干跑、回归按路径选面，成本都不高。触发＝换血重锚或回归选面成为瓶颈时，评估按内容哈希复用已验证组合 | 2027-01-09 | 记档待定 |
| P166 | L043 | 已验证组合数的统计（FormalGen：登记册 8→32，单律证明 4 倍、双机制认证链 27 倍）。本仓没有带输入、输出、适用条件的机制登记册，这个读数既无生产者也无消费者。触发＝机制登记册建立后再统计 | 2027-01-09 | 记档待定 |
| P167 | L043 | 验收报告的 `na`（说明里写「无法判定的理由」）允许按 verdict=pass 完成任务（`runtime/hermes_cli/acceptance_report.py:26,278-282,311-330`）；Deep Agents 的评分中间件把确证不了的判据一律判未过（`middleware/rubric.py:156`），评分覆盖不足时「满意」降级（`rubric.py:739-772`）。做法＝把「不适用」与「未能核验」拆成两种判定，后者不得完成。2026-12-10 由 L044 执行：已落地，新增 `unverified` 判定，带它的报告不能完成，`na` 的说明命中「没能核验」词表即拒；补丁 814 之后新增补丁 834 对齐补丁链（规格 `2026-12-10-l043-rulings-followup-absorption.md`）；宿主部署见 P171 | 2027-01-09 | 吸收 |
| P168 | L043 | LangChain 官方博文《Improving Deep Agents with Harness Engineering》（2026-02-17）的四条机制：退出前强制核验、迹线分析、循环检测、推理预算分档。本轮只取到工具生成的摘要；博文点名的退出前核验与循环检测两个中间件在 deepagents 源码零命中。触发＝读到博文全文或对应源码后按新材料再裁 | 2027-01-09 | 记档待定 |
| P169 | L043 | 模型专属的 harness 配置（deepagents 按提供方或模型调工具面与提示，见仓库 `libs/ARCHITECTURE.md` 中间件一节与 `profiles/harness/`）。本仓能力矩阵按风险分档路由，没有按模型调 harness。触发＝多模型同卷评测显示同一 harness 下差异显著时立项 | 2027-01-09 | 记档待定 |
| P170 | L044 | 测试的条件跳过不在未完成用例审计内（P164 的边界）：2026-12-10 实测四个扫描根下 `skipIf` 53 处（`describe.skipIf` 28、`it.skipIf` 25）、别名写法 `cond ? it : it.skip` 9 处，Python 测试另有 `skipif` 8 处。环境长期不具备时这些用例长期不跑，没有读数会提醒。触发＝回归面出现跳过数持续非零且环境短期不会具备时，评估把条件跳过纳入只许减基线，或给跳过数加阈值告警 | 2027-01-09 | 记档待定 |
| P171 | L044 | 验收报告「未能核验」判定（P167）的宿主部署：仓内运行时模板、补丁链、文档已对齐，宿主 `~/.hermes/hermes-agent` 上仍是三态。部署分两步：`node scripts/deploy-agent-runtime.mjs --export-host-patch --write` 重导宿主载体补丁，再执行 `bash ~/.hermes/patches/apply-source-patches.sh`；第二步会重启网关、打断在跑的智能体会话。触发＝用户点头后执行，执行后跑 `overlay.py verify`，并用一份含 `unverified` 项的报告确认完成被拒 | 2027-01-09 | 记档待定 |
| P172 | L045 | OpenExecutive #1255（aaf32736）follow-up 三件套：自动 follow-up 每人独立开关默认关＋每线程终身一条（读全部分类账无视状态/年龄）＋发送门禁不变。本仓催办面只有纯路由解析端点（`custom/server/kanban/owner-routed-nudge.ts`，delivery.state 恒 routed-only 不发送），无自动发送宿主。触发＝自动催办发送机制立项时按三件套落地（默认拒绝＋幂等封顶＋门禁不绕） | 2027-03-11 | 记档待定 |
| P173 | L045 | OpenExecutive #1226（d4ae0e60）+#1258（dbcaf553）内容检查来源分型：how-to notes 与回看回复按来源分型过检（我方语境声明前置于 fence）＋自写词清单镜像构建期生成。本仓无 prompt-injection 内容检查面（custom/ 零命中；N1'' 机制在 team/runtime 技能域）。触发＝该机制立项时按分型落地 | 2027-03-11 | 记档待定 |
| P174 | L045 | HelixHarness 证据三态判据（cd81cf9b+4e25eb37）：未采集（None=未知）≠未知≠实测零（0）分列、reason_code 只收机器码白名单、runtime 不可用 WARN 放行不伪造结果。落点＝本仓 obs-signals contextReads 与 eval 证据投影的既有 fail-soft 面＋一条守门测试，不引新机制。2026-12-11 复盘批落地：lib/evidence.ts 三态类型＋context-reads/signals/collect 三文件 evidenceStatus/reasonCode 白名单（CONTEXT_READS_REASONS 五码、OBS_SIGNALS_REASONS 四码）＋eval/types.ts reason 收紧五码闭集＋守门 evidence-tri-state.test.ts 11 用例（spec 2026-12-11-full-retro-round D2） | 2027-03-11 | 吸收 |
| P175 | L045 | x402 efa5609b 幂等前置拒签：不可逆动作（签名/扣费）前置幂等守卫——已尝试过的支付先拒后签。触发＝本仓不可逆动作链（审批/发布/结算类）加前置幂等检查时对齐 | 2027-03-11 | 记档待定 |
| P176 | L045 | x402 ff5b105e+29e02f04 结算归属 pin：水位线乐观锁防双扣＋退款归属由通道固定（receiverAuthorizer）不由调用方自报。触发＝本仓多写方结算/积分链路立项时对齐 | 2027-03-11 | 记档待定 |
| P177 | L045 | x402 d56ff1c5 错误路径头卫生：内部协商头（Settlement-Overrides）不进错误响应。触发＝本仓错误信封审计（envelope-change-audit 先例）时核对协商面头部 | 2027-03-11 | 记档待定 |
| P178 | L045 | shirudo 密钥面校验语义（0f278e28/a35b4ec8）：凭据类输入在触密钥操作前完成身份绑定字段全量比对＋钥型硬限长＋指名报错；单比特变异测试法（改一个字节证明唯名字比对能拒）可照抄进本仓守门测试设计 | 2027-03-11 | 记档待定 |
| P179 | L045 | shirudo 角色授予执行层绑定（ebf17513，KP Singh）：白名单 inode＋单槽版本化 map＋BPF 只读＋装后冻结＋symlink/目录/空/畸形一律不授角色（fail-closed）。直对本仓不变量 3「执行层强制」——触发＝本仓角色/权限授予面增加绑定类机制时对齐 | 2027-03-11 | 记档待定 |
| P180 | L045 | pi-harness e10c475fd（ERNDL-1588）路径包含性检查缺陷模式：`startsWith("..")` 把 `..generated` 误判越界，五处同错，修复＝按分量判断＋五处合一＋负测试。原定落点 swarm-yuan `references/defensive-patterns.md` 不存在——新建 references 档有分发面连锁（references.tsv/UNIVERSAL_FILES/预算账本），并入复盘批评估落点后再落。2026-12-11 复盘批落地：references/defensive-patterns.md 新建随发（standard 档）＋分发面全链（dist.tsv/UNIVERSAL_FILES 重生成/facts 三键/references.tsv），预算第 39 次逐例登记 628736→632832（实测 628994B；spec 2026-12-11-full-retro-round D3） | 2027-03-11 | 吸收 |
| P181 | L045 | Sage 8e198f4627 游标增量召回＋发布边界＋会话级失败隔离：BM25 索引从整建改游标增量、未发布页对前缀查询不可见做成数据库层硬约束、每条 SAVEPOINT 单条失败只回退该条。触发＝本仓记忆/检索面做增量索引时对齐（锚 sagents/v2/session_memory/plugins/sqlite_bm25.py:150-204） | 2027-03-11 | 记档待定 |
| P182 | L045 | Sage 5629d1ab0e 有界重放＋内容寻址检查点＋损坏拒绝续跑：32 修订分页重放、sha256 寻址附件先发布后引用、decode 五重校验不符抛 CORRUPT_STATE 且 `safe_to_resume=False`。与验证门同构——触发＝本仓断点续跑/检查点面（session_checkpoint 补丁族）演进时对齐 | 2027-03-11 | 记档待定 |
| P183 | L045 | MiniMax Code write 防覆盖守卫：write 拒覆盖未读/外部改动文件（0.8.0）＋嵌套启动前置阻断。吸收动作＝先审计本仓 write 面与 studio v0.8.28 文件覆盖防护的覆盖差（未读/外部改动两态是否都拦），再定落地 | 2027-03-11 | 记档待定 |
| P184 | L045 | MiniMax Code 失能 Skill 经 tool_search 解锁修复（0.8.5 洞修）：失能技能的工具不得经搜索通道解锁。吸收动作＝先审计本仓与 zcode 的技能供给面是否存在同型洞（技能禁用后工具面是否真的收口） | 2027-03-11 | 记档待定 |
| P185 | L045 | semantica 升级门三重开条件（12-03 门维持停的新理由＝pillow 共享载体红线＋断链未修）：①改独立 clone+venv 装法消解 pillow 共享载体风险②等 0.8.1+（发版 2 天后又落 17c 全 bugfix）③先修 `custom/server/decisiongraph/semantica-bridge.py` 经 `semantica-client.ts:46` 解析 `~/.hermes/hermes-agent/venv/bin/python` 的断链——该路径 agent v1.0.0 后不存在，桥 fail-soft 静默断链，studio-decisions.json 最后写入 2026-10-12，断流两周无人发现。断链修复建议独立 fix 卡（复盘批候选）。③已于 2026-12-11 复盘批收口：探测链 venv→venv.py311→mcp-installs/.venv×双基座（HERMES_HOME＋根 ~/.hermes 兜底，本机实测根基座 `import semantica` OK）＋一次性 WARN 可见降级＋kgStatus reasonCode 白名单（spec 2026-12-11-full-retro-round D1）；①② 仍在门内，门维持停 | 2027-03-11 | 记档待定 |
| P186 | L045 | 台账卫生：🔴 线每轮刷新把 compare 原文落证据目录，堵「沿用上轮计数未复测」的口子（本轮 HelixHarness 发现 12-06 的「17c」实为 12-03 读数沿用） | 2027-03-11 | 记档待定 |
| P187 | L045 | x402 npm/PyPI 通道积压 55c/54c（停更 10d/9d 超此前 8-11d 节奏，13c 已带 changeset 排队，双通道版本号已脱钩）：吸收轮走源码级，不等发版；下轮点名复测时先查通道是否恢复 | 2027-03-11 | 记档待定 |
| P188 | L045 | pi-harness p4 角色模型重构（12-07 3fc36c44c「roles in the World」，121c）：veto/tickUnion 换成 role rows who-wins，必吸收①的上游对照锚换轴（rules.ts:537/:550 语义原位但机制改写）。触发＝下轮 pi delta 时按 who-wins 语义重读并改写台账锚注（O-C） | 2027-03-11 | 记档待定 |
| P189 | L046 | `gateway.api_port`（上游 1.0.1 新增）：给主进程的私有回环监听器钉端口，默认 0＝临时端口、默认行为不变；填了非端口值直接报配置错而不是回落随机端口。触发＝推演多实例或沙箱需要可预期的本地回环端口（SSH PermitOpen 或系统沙箱只放行已知端口）时，评估在推演配置里钉住；当前推演环境不钉。锚 vendor/hermes-agent/gateway/run_runtime_listener.py:52-73 | 2027-03-12 | 记档待定 |
| P190 | L047 | app 连接令牌刷新端点（上游 ekko-studio #3994，v0.8.41 新增公开接口 `POST /api/auth/app-token/refresh`）：已过期的 app 连接令牌，只要设备连接没在 Studio 里被删除，就能一直换出新令牌；请求里的 device_code 是可选项，不带也能续期。上游这是为手机端自动续连做的设计，代价是泄露的令牌没有「到期即失效」这一层保护，撤销只能靠删除设备连接。触发＝本仓对外提供手机 App 连接、或需要给连接设最长寿命时，评估在本仓收紧（device_code 必填、连接最长寿命、刷新限速）。锚 vendor/hermes-studio/packages/server/src/modules/studio/controllers/auth.ts 的 `appTokenRefresh` 与 middleware/auth.ts 的 `inspectAppUserToken` | 2027-03-12 | 记档待定 |
| P191 | L049 | 上游轮末钩子多带失败次数与故障类别（hermes-agent v1.0.5 提交 `c8cca09636f`，`agent/turn_finalizer.py` 的 on_session_end 钩子字段）。本仓补丁 599 的轮末审计目前自己数失败次数。触发＝下次改 599 或它的消费方时，评估改读上游字段，去掉一份重复计数。锚 vendor/hermes-agent/agent/turn_finalizer.py（v1.0.5） | 2027-03-16 | 记档待定 |
| P192 | L049 | 上游插件目录里按描述与本仓补丁同类的 8 个社区插件（hermes-kanban-capacity、kanban-board-context、local-memory、agentmetrics、advanced-kanban、agentsentinel、autobot-governor、advanced-skill-review）。只读了目录描述，没有读源码，属摘要级材料。触发＝单开源码级吸收轮，逐个对照补丁 419/478/688、799、406/407、602/599、786/789、806/401、400/604/410 出裁决矩阵 | 2027-01-15 | 记档待定 |
| P193 | L049 | 补丁 753 把 `agent.max_turns` 默认设为 200 轮，上游 v1.0.5 默认仍是不限（`hermes_cli/config_defaults.py` 第 62 行为 None）。这是既有分歧，本轮上游没有改。触发＝用户裁决继续用本仓默认还是回流上游；裁决前不动 | 2027-03-16 | 记档待定 |
| P194 | L049 | runtime 覆盖层守门 `scripts/maintenance/runtime-manifest-reconcile.mjs --check` 没有接进任何测试面或回归矩阵：2026-12-16 实测主干上守门模式是红的（13 条未定性差异，退出码 1）却无人看见，覆盖层镜像自 2026-12-11 起三轮换血没有跟上。本批把未定性差异对齐到 1 条。触发＝用户裁决是否接入回归矩阵合并档（接入须按仓规第 13 条在机制预算登记退役条件） | 2027-01-15 | 记档待定 |
| P195 | L049 | 覆盖层件 `tools/file_tools.py`（runtime 独有的 38 行守卫 `_check_stale_repo_write`，2026-11-21 覆写事故的防护）：上游 v1.0.3 把 `tools/file_tools.py` 拆进 `tools/builtin/files/` 包并删除原模块，这个覆盖层件从此不再被任何代码导入，守卫实际失效。触发＝用户裁决重新落位（迁进 `tools/builtin/files/tool.py` 的写路径并回植补丁链，上游 v1.0.5 已自带文件版本台账 `tools/builtin/files/state.py` 可对照）还是退役 | 2027-01-15 | 记档待定 |
| P196 | L049 | 本批查出的三处缺口（补丁 828 存储层两段丢失、786 提醒取库入口失效、788 记忆反思取库入口失效）在宿主 `~/.hermes` 上是否同样存在，取决于宿主补丁集，本批没有核验也没有动宿主。触发＝用户点头后做宿主覆盖层交付（导出宿主补丁、跑宿主管线、重启网关） | 2027-01-15 | 记档待定 |
| P197 | L049 | ekko-studio 上游在 2026-12-15、12-16 连发 v0.8.45、v0.8.46；用户本轮只点名 hermes-agent，本批基线维持 v0.8.44。触发＝用户裁决是否另立批次换血 。2026-12-17 吸收总账 L050 批已换血到 v0.8.46 | 2026-12-23 | 吸收 |
| P198 | L049 | 宿主 ZCode 应用已升到 4.2.1（`/Applications/ZCode.app` 实测），仓内 zcode 基线仍是 4.2.0、快照目录只到 `zcode-420`；合并档回归的编码引擎配置目录快照面（`catalog-check`）在换血前的主干上就是红的（2026-12-16 实测同样的报错「本机 ZCode 4.2.1 无快照」）。触发＝下一轮 zcode 同步批：上游 main 同步到 4.2.1 并 `npm run catalog-check -- --refresh` 重建快照 。2026-12-17 吸收总账 L050 批已重建 4.2.1 的词条快照（zcode-421），编码引擎配置目录快照面转绿；源码基线待上游 main 变更后再同步 | 2027-01-15 | 记档待定 |
| P199 | L050 | hermes-studio v0.8.45 把登录页重做（上游 `a70291171`，843 行：密码显示切换、登录前主题与语言切换、锁定提示一键复制、多主题布局）；本仓 13 枚补丁在同一文件上做 Matrix 登录、快捷账号、落地页，本批整文件保留本仓版本（登录功能零变化），上游新视觉没有带进来。触发＝用户裁决是否移植；移植要把 13 枚补丁的定制重做到新设计上并做真实浏览器走查 | 2027-01-15 | 记档待定 |
| P200 | L050 | hermes-studio v0.8.46 起，已配对的设备所有者可经 App 浏览器访问电脑本机回环地址的任意 TCP 端口，包括没有独立登录的本机服务（上游 `bdf3d71c4`，app-relay 不再绑定单一地址），这是默认行为变化。触发＝用户裁决本仓的安全审计面与 Windows 离线部署文档（`docs/windows-x64-setup.md`）要不要写明这条、要不要给 app-relay 加可配置的收口 | 2027-01-15 | 记档待定 |
| P201 | L050 | 本机已装工具落后上游十件（只读实测，升级属宿主操作只登记）：codex 0.173.0（上游 0.178.0）、dsh-TUI 0.20.2（0.21.3）、claude-mem 17.3.2（17.11.0）、ocr 1.14.12（1.14.14）、openspec 2.3.0（2.4.1）、ruflo 3.85.6（3.88.0）、graphify 0.9.129（0.9.130）、superpowers 7.0.0（7.1.0）、exa-mcp-server 清单锚 3.5.1（3.5.2）、jadx-headless-mcp 0.8.0（0.8.1，REA 官方锚口径仍 0.8.0）。触发＝用户点头后做本机升级批（联网，按宿主操作规程） | 2027-01-15 | 记档待定 |
| P202 | L050 | 共用的 `vendor/hermes-studio/node_modules` 没有按 v0.8.46 的锁文件重装：锁文件把 Vite 升到 8.3.7（修开发服务器漏洞 CVE-2026-140097）并新增 6 个 WASM 回退包，实际装着的仍是旧版，修复没有落到开发服务器上；重装要联网，且改的是所有会话共用的依赖实例。Windows 离线安装模板若整目录打包，体积与平台过滤也要复核。触发＝网络可用且没有其他会话占用时，由用户点头重装（`npm ci`），装完跑 build 与 vitest 两轴 | 2026-12-24 | 记档待定 |
| P203 | L050 | 补丁自带的 studio 测试没有可跑的入口：补丁 000 与 111 把 vendor 树 `vitest.config.ts` 里的 `@/custom` 别名指到 `../../overlay/custom/client`，这个目录在单仓布局里不存在（构建与开发服务器走注入生成的 `vite.config.overlay.mts`，不受影响；补丁 160 在 `vite.config.ts` 里写的同一路径同理已被盖住）。后果：补丁 055 到 060、412、144 带的 8 个测试文件里 6 个在注入态加载即失败；上游 v0.8.46 新增的 `tests/client/session-batch-archive.test.ts` 也因此加载失败（别名改指 `custom/client` 后 3 例通过；6 个补丁测试文件 25 例通过、2 例失败，新旧两棵注入树读数相同）。回归矩阵里没有任何一面跑这些测试。触发＝用户裁决：只修三枚补丁的别名，还是同时把这批测试接进回归矩阵（要先把 2 例存量红清掉、登记测试面、按机制预算配对退役项） | 2027-01-15 | 记档待定 |
| P204 | L050 | v0.8.46 换血时补丁 313（消息队列内联编辑与拖拽重排）与上游的安全插入按钮合在同一个浮板组件里，只做了组件级渲染测试（6 例通过，换血前的树反向对照成立），没有在真实浏览器里走查合并后的浮板。触发＝下次动消息队列面板或做合并后走查批时补做 | 2026-12-24 | 记档待定 |
| P205 | L050 | Claude Code 2.1.347 的记忆防覆盖修复（不再覆写没读过的存量记忆，也不覆写其他会话新写进 MEMORY.md 的行），与 P183（MiniMax 写入防覆盖守卫审计）是同一类问题。触发＝P183 审计时把这条一并纳入范围，不单独立项 | 2027-03-11 | 记档待定 |
| P206 | L050 | Claude Code 2.1.347 与 2.1.348 的 rm 防护（macOS、Linux、WSL 上拒绝删除家目录、整盘和顶层系统目录，脚本里也拦），与本仓「边界上的确定性检查优先」同向。触发＝用户裁决是否在宿主执行层加同类硬拦（属宿主操作，走宿主补丁规程） | 2027-01-15 | 记档待定 |
| P207 | L050 | Qwen Code 0.30.2 落地 Agent Plugins 1.1.0 草案的 portable hooks（SessionStart、UserPromptSubmit、PreToolUse、PostToolUse、Stop 五种），钩子面第一次出现跨工具标准草案的产品落地。触发＝与锚①（四家钩子汇流）同批审，回看日沿用 2027-01-06 | 2027-01-06 | 记档待定 |
| P208 | L050 | CodeBuddy 2.191.2 的本地网关开关与强制鉴权（`CODEBUDDY_ENABLE_HTTP_GATEWAY` 默认开、置 0 关闭本地 HTTP 与 ACP 入口；`CODEBUDDY_GATEWAY_AUTH=password`），本地网关安全面的参照样本。触发＝zcode 本地网关若立项时对照 | 2027-01-15 | 记档待定 |

记档待定项的退役判据沿用域退役判据：多轮确认人与智能体都不用才退役，入站引用数只是静态证据。

## 三、规程地图

| 路径 | 所属侧 | 角色 | 说明 |
|---|---|---|---|
| `team/skills/devops/article-methodology-fusion/SKILL.md` | 三侧共用 | 规程 | 规程正本：跨对象总规程（五步、五判定、三档成色）加文章源 6 步流程 |
| `team/skills/devops/harness-fusion-patterns/SKILL.md` | hermes 智能体团队 | 规程 | 代码仓源的融合工作流；判定词与成色指向规程正本 |
| `team/skills/devops/fusion-landing-audit/SKILL.md` | hermes 智能体团队 | 规程 | 回看程序：原子粒度对账与复盘报告 |
| `team/skills/devops/research-ledger-reconciliation/SKILL.md` | hermes 智能体团队 | 规程 | 季度对账程序：历史调研全量对账 |
| `team/skills/devops/tech-component-ledger-refresh-orch/SKILL.md` | hermes 智能体团队 | 规程 | 组件版本轴的台账刷新程序（方法论类材料不入组件表） |
| `skills/swarm-yuan/docs/design-evolution.md` | swarm-yuan | 规程 | 决策 36、39、46：吸收物处置、证据分级、入库前两问 |
| `team/shared/research/absorption-ledger.md` | 三侧共用 | 真值 | 本总账：轮次与记档待定 |
| `team/shared/research/tech-components-ledger-20261027/tech-components-ledger.md` | 三侧共用 | 真值 | 技术组件台账终态单文件 |
| `skills/swarm-yuan/references/capability-map.md` | swarm-yuan | 真值 | 方法论与运行时登记，G25 双向对账 |
| `skills/swarm-yuan/docs/upstream-baseline.md` | swarm-yuan | 真值 | 上游运行时的版本基线与漂移状态 |
| `skills/swarm-yuan/docs/research/2026-10-20-absorption-ledger-and-capability-inventory.md` | swarm-yuan | 已冻结 | 2026-10-20 的派生视图，10-24 后停更，文件头已标冻结 |
| `docs/superpowers/specs/registry/` | AIStudio | 已退役 | 规格按域登记机制：2026-11-05 立，2026-11-28 退役；目录冻结保留，脚本见 git 历史 |
