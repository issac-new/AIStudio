# 情报：OpenAI Daybreak 产品化——红队验证 + Defense Factory 修复流水线双模块

- 标签: openai-daybreak, ai-secops, finding-validation, patch-verification, codex-security
- 概括: OpenAI 2026-11-12 "Cyber at the Frontier" 发布 Daybreak（Red Team + Defense Factory 双模块），把 agent 渗透测试、漏洞验证、补丁生成串成商业闭环；补丁永不自动部署，人工审核为硬门禁
- 类型: fact（产品里程碑 + 工作流对标锚）
- 日期: 2026-11-14（FreeBuf 512454 转述触达；一手源 2026-11-12/13）

## 完整打法

（<gap-id> / <card-id>；判定 ADOPT（限定增量）——机制面集群已有等效承载，真增量=商业闭环证据 + 三态裁决/补丁验证工作流的一手锚点）

- 事件（observed，OpenAI 官方产品页 + SecurityWeek 2026-11-13 + FreeBuf 512454 二手转述，三源一致）：
  OpenAI 2026-11-12 在 Cyber at the Frontier 活动发布 Daybreak 双产品：
  - **Daybreak Red Team**（早期访问申请制）：多 agent 协同对 Web 应用做渗透测试；
    用源代码 + 运行上下文梳理攻击路径并确认漏洞真实存在；可验证三类外部输入——
    代码扫描器输出 / bug bounty 提交 / 漏洞披露报告（"finding validation as a product"）；
    补丁上线后**复测补丁是否真正阻断利用**（patch efficacy retest）；
    scope 控制 = 隔离环境 + Guardian 审核（限定 agent 可达的应用与端点）。
  - **Daybreak Defense Factory**（ChatGPT 插件，preview）：接收 Red Team 及其他
    安全工具（Wiz / Snyk / Endor Labs 可导入）的 findings，agent 在代码中追溯根因并
    生成初步补丁；工程师在 Codex 中查看证据、调上下文、审核测试后合并；可对接
    GitHub 仓库（默认分支全量或指定路径）、监控新提交、设定期扫描、PR 合并前
    安全审核；桌面应用支持扫本地未提交修改；deep scan 多轮模式（更多时间+token）。
  - **补丁不自动部署**（SecurityWeek 明示）——合并决定权在工程师。
  - 补充（<gap-id> / FreeBuf 512428 转述，二手标注）：Defense Factory
    agent 搭载「GPT-6 Cyber 等 OpenAI 网络安全专用模型」——**仅 512428 转述，
    官方产品页（2026-11-25 复核）未载模型名**；其持续监控仓库+传入提交并自动生成
    修复的始终在线服务，512428 称为 **Codex Security Cloud**（产品页"scan new
    commits / recurring checks"能力可佐证，服务名未在一手页出现）。
- 能力分层（observed，openai.com/daybreak/）：
  **Daybreak Blue**（防御侧：漏洞发现/验证/修复/威胁建模/安全调查）与
  **Daybreak Red**（进攻侧：授权红队/渗透/exploit 验证，需单独审批 + 更严 safeguard）。
  申请准入 = OpenAI 审核身份 + 用途（Trusted Access）。
- 开发者博客关键工作流细节（observed，developers.openai.com/blog/scaling-cyber-defenders-with-daybreak）：
  - Codex Security 消费 **SARIF / GitHub code-scanning / Dependabot / 安全公告 /
    Jira / Linear** 等来源的 findings；
  - 每 claim 裁决**三态**：evidence supports action / not applicable / requires
    further review——与 fp-check 三态账本（Candidate→Confirmed 六门）同构，且
    与集群 output-contract「证据分级 + 保留意见照写」一致；
  - 补丁流程要求**回归测试先红后绿**（fails before the fix, passes after）——
    与集群 TDD/fail-first 验收纪律同构；无法安全构造测试时**记录未验证项**而非放行；
  - commit 监控持续复审 + 威胁模型随架构更新。
- 与集群机制对照（derived，逐条已验证有承载）：
  | Daybreak 机制 | 集群等效承载 | 状态 |
  |---|---|---|
  | finding 三态裁决 | fp-check 六门 + 三态账本 | 已有 |
  | 补丁充分性复测 | patch-diff-exploit S4b 三判据 | 已有 |
  | scope 隔离 + Guardian 审核 | scope-gate（consent.txt + 危险操作放行） | 已有 |
  | 人工合并硬门禁 | inline fix 由 worker-coder 执行 + 人工 review | 已有 |
  | Blue/Red 准入分层 | hack-team 攻/防 profile 分工 + 授权门 | 已有 |
  | 红队模块验证 bounty/扫描器产出 | audit-orchestration 四阶段 + verify_finding.py | 已有 |
- **真增量（本卡落库理由）**：
  1. **商业闭环证据**：AI agent 安全测试→修复流水线的头部厂商产品化时点锚
     （2026-11-12），接续 openai-948（进攻侧成本模型）与 anthropic-mythos-5-2
     （能力基准），构成 OpenAI 系安全能力时间线第三锚；
  2. pentest-methodology-fusion 机制#4 观察项 O-2（7×24 持续红队自家基础设施）
     的引用锚点——Daybreak Red Team 即该能力的商业形态，"无漏洞数披露"口径仍成立；
  3. **"补丁永不自动部署"** 作为行业纪律背书：agent 生成补丁默认人审，对齐集群
     staged-action 协议与 hack profile 高风险命令 Guardian 二审的既有红线；
  4. 三态裁决 / fail-first 回归测试两条工作流在头部产品中的一手锚，可用于
     反驳"AI 安全 agent 可以跳过验证直接出报告/直接改代码"的压缩诉求。
- 情报层注意：Daybreak 为 OpenAI 托管 SaaS，红队 agent 流量出自 OpenAI 基础设施，
  不构成 agentic-tool-fingerprint 检测目标（区别于 Nightingale/GitGuardian 普查的
  自建框架）；对防御侧的启示是"自家服务会被客户用 Daybreak 类工具测"，
  检测面归入 O-2 持续红队循环范畴。
- 一手源锚点：
  - https://openai.com/daybreak/red-team/
  - https://openai.com/daybreak/defense-factory/
  - https://openai.com/daybreak/（Blue/Red 准入分层）
  - https://developers.openai.com/blog/scaling-cyber-defenders-with-daybreak
    （SARIF 消费 + 三态裁决 + fail-first 回归 + 人工合并）
  - https://www.securityweek.com/openai-unveils-daybreak-red-team-defense-factory-security-tools/
    （2026-11-13；发布时点 + Wiz/Snyk/Endor Labs 导入 + 补丁不自动部署）
  - https://www.freebuf.com/articles/development/512454.html（二手转述，触达源）
  - https://www.freebuf.com/news/512428.html（二手转述，<gap-id> 触达源；
    独有细节=GPT-6 Cyber 模型名 + Codex Security Cloud 服务名，均待一手确认）

> 更新（2026-12-14，<gap-id> / <card-id>）：GPT-6 Cyber 模型名已一手确认——
> openai.com/index/introducing-gpt-6-cyber：ExploitGym 48.5%（GPT-5.6 Cyber 32.1%）、
> ExploitGym Honeypot 越界回避 99.93%（无部署提示）/100%（有部署提示）、
> RemoteExploitBench 完成 95%（GPT-6 Astra 拒答 100%）、Preparedness 定级 Critical、
> 81 个 Firefox 高危已出 MFSA 2026-118；948 LPE 即 GPT-6 Cyber 产出（openai-948
> 条目归因同步升级，本条不改正文）。原 512428 独有细节中「Codex Security Cloud
> 服务名」仍未在一手页出现，待确认口径不变。
> 详见 knowledge/mopmonk-exploitgym-security-llm-landscape.md
