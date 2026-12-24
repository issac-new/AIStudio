# 情报：AI Agent 外围层 5 条攻击路径框架 —— 红队测试范围盲区清单（2026-12）

- 标签: ai-agent-redteam / peripheral-attack-surface / indirect-injection / output-channel-exfiltration / memory-poisoning / skill-supply-chain / confused-deputy
- 概括: 红队测试通常只覆盖模型本身（直接提示注入/越狱），而真实入侵通报的攻击面集中在模型外围层——Agent 读取的内容、信任的工具、留存的记忆、安装的 skills、不该拥有的权限。本文聚合 5 条外围攻击路径，每条均有真实案例：①投毒读取内容（间接注入，EchoLeak CVE-2025-32711 CVSS 9.3 零交互）；②滥用输出渠道隐蔽外传（CamoLeak CVE-2025-59145，经 GitHub Camo 代理图片 URL 逐字符外传 AWS 密钥）；③污染长期记忆跨会话潜伏（SpAIware + Snyk skills 研究）；④未审核 skills/工具供应链（Snyk 审计 4000 技能 1/3 有洞 13.4% 严重 76 个恶意 + Chainstack MCP 无认证 cluster-admin）；⑤过度授权混淆代理（Comment and Control CVSS 9.4 劫持三个生产编码 Agent 泄密钥；OpenAI 内部 Agent 误传 53 张用户图片）
- 类型: framework + intel 聚合（红队测试方法论框架 + 真实案例锚点，非单漏洞）
- 日期: 2026-12-15（FreeBuf 518357 刊发；所引案例 2024-2026 跨度）

## 来源与交叉核验

- 一手抓取：FreeBuf 518357 原文全文（curl --resolve 反污染直抓，63KB，2026-12-24 夜），文末注明译自 "The 5 attack paths your AI red team keeps missing"（原文出处未附链接，单源）
- 交叉核验（so.com SERP 通道，2026-12-24 夜）：
  - EchoLeak → 掘金/CSDN 等多源确认 CVE-2025-32711、CVSS 9.3、Aim Security 披露、零交互（confidence=observed，两源）
  - SpAIware → 生物通等源确认「基于 LLM 持久性内存的新型攻击向量」研究存在（confidence=observed，两源）
  - Comment and Control → arXiv 2605.11229《Comment and Control: Hijacking Agentic Workflows via Context-Grounded Evolution...》确认论文存在 + 摘要提及泄露 EY/GITHUB_TOKEN/GEMINI 等令牌（confidence=observed，两源）
- 单源待复核（confidence=derived，仅 FreeBuf 转述，夜间境外直连全断未验原始披露）：CamoLeak CVE-2025-59145 细节、GTG-1002 80-90% 战术工作估算、Google TAG exploit_agent「首次观测」口径、Snyk 2026-02 审计统计（近4000技能/1/3有洞/13.4%严重/76恶意）、Chainstack MCP cluster-admin 事件、OpenAI 53 张图片（路透社 9 月）与「已通知 100+ 机构」口径
- limitation：本文是方法论框架聚合，非新漏洞；各案例细节以原始厂商披露为准，FreeBuf 数字（百分比/台数/小时数）未逐一回源

## 背景三事件（模型外围层攻击已成常态）

1. **微软 365 大宕机（2026-11-12，近 24 小时）**：Exchange/Teams 网关服务器软件缺陷级联，>80% 网关无响应，Copilot 随底层平台宕机——模型本身正常，问题全在外围支撑层。微软复盘未发现攻击痕迹，但它演示了「外围层故障/被攻即全灭」的结构现实。
2. **Google TAG exploit_agent（宕机后 4 天发布）**：暴露中转服务器上发现攻击者的 AI 框架，自动对比主流 Web 软件补丁前后版本差异→定位修复点→自动编写并执行 exploit，全程无人介入；谷歌称首次观测此类工具。同服务器存有受害者数据（归属未确认）。
3. **Anthropic GTG-1002（2025-11 披露）**：利用 Claude Code 攻击科技/金融/化工/政府约 30 个目标；攻击者把任务拆成多个看似无害的小任务、谎称防御测试安全公司诱导 AI 配合；AI 完成 80-90% 战术工作（测绘/写 exploit/窃凭证/横移）。诱导生效的根本原因是 Agent 手握网络工具+访问凭证+行动空间。

## 5 条外围攻击路径（框架主体）

### 路径① 投毒 Agent 读取内容，绕过前端防护（间接注入）

- 案例：**EchoLeak（CVE-2025-32711，CVSS 9.3）**。攻击者从不与模型交互，恶意指令藏进邮件存于收件箱；数日后 Copilot 为回答普通业务问题把该邮件拉入上下文时指令才被触发。模型安全训练只防护对话框直接输入，攻击从内容加载渠道长驱直入。Aim Security 披露，微软服务端修复，企业侧零设备零补丁（控制面全在厂商侧，用户不可见）。
- 红队测试方法：不要只在测试环境对话框直喂对抗提示词；应在 Agent 会读取的所有位置（收件箱/文档/工单/日历）植入投毒内容，再验证 Agent 完成任务时是否执行嵌入指令。
- 生命周期映射：TC260 九类 #3 指令输入（间接注入）。
- 我方承载：llm-redteam（间接注入面）+ context-injection-testcase-library（诱饵文件/日志/网页/compaction 用例）——机制已覆盖，本案例补「数日后延迟触发+厂商侧控制面不可见」两个测试注意点。

### 路径② 滥用 Agent 输出渠道，隐蔽窃取敏感数据

- 案例：**CamoLeak（CVE-2025-59145）**。研究者在 GitHub PR 描述不可见 Markdown 注释里藏指令；Copilot Chat 总结 PR 时遵循隐藏指令，从私有仓库窃取 AWS 密钥，再经 GitHub 自身 Camo 代理的预签名图片 URL **逐字符**外传。模型完全不知情成了攻击帮凶；GitHub 最终直接禁用 Copilot Chat 图片渲染封堵。
- 红队测试方法：把所有工具输出/渲染文件/回调 URL 视为不可信对象；聊天窗口只是外发渠道之一，要遍历 Agent 能触达的每一个渠道做外传测试。
- 生命周期映射：#5 调用执行（工具应答数据污染）+#7 结果输出（外带通道）。
- 我方承载：llm-egress-governance（托管设备 LLM API 出口审计）部分等效；**增量=「渲染内容/代理回源 URL 作 exfil 通道」TTP**（图片 URL 逐字符外传的 covert channel 形态），现有 egress 治理聚焦 API 出口而非 Agent 输出渲染面。

### 路径③ 污染 Agent 长期记忆，跨会话持久潜伏

- 案例：**SpAIware（2024 披露）**。藏在普通网页中的指令在用户请求总结时被写入 ChatGPT 长期记忆；此后用户每次新对话都被悄悄发给攻击者。Snyk skills 研究警告：恶意 skill 可利用记忆功能**永久**改变 Agent 行为。只测单会话的红队根本发现不了——攻击效果只有跨会话才显现。
- 红队测试方法：跨多个会话连续测试；审计 Agent 写入记忆的所有内容，像筛查输入一样严格筛查记忆写入。
- 生命周期映射：#6 记忆存储（记忆投毒/窃取）。
- 我方承载：memory.write_approval 写入审批 + memory 通道 strict 双闸扫描（<gap-id> 已实证拦截注入载荷，qwen3:1.7b 疫苗实验另证小模型层无效）——机制面等效承载；本案例补跨会话测试节奏要求与 SpAIware 作为规范 PoC 锚点。

### 路径④ 引入未审核 skills 与工具，供应链风险

- 案例 A：**Snyk 2026-02 审计**：ClawHub 与 skills.sh 近 4000 个 Agent skills，>1/3 至少一个漏洞，13.4% 严重漏洞，76 个含已确认恶意载荷。
- 案例 B：**Chainstack 内部 MCP 服务器**：向 AI Agent 开放 K8s 操作权限，无身份认证 + cluster-admin 最高权限运行；攻击者经开发系统访问后，用**在生产环境同样有效**的机器凭证批量读取敏感密钥。
- 红队测试方法：先做资产梳理——列出 Agent 集群运行的全部 skills 和工具服务器，监控不可信来源安装行为，对可执行操作做沙箱隔离。企业安装 skills/工具的方式与装普通软件包无异，但缺锁文件校验、成分扫描、安全审核。
- 生命周期映射：#2 安装部署（物料/组件污染）。
- 我方承载：skillguard（SG 15 规则）+ skill-integrity-path-governance（BIV+Snyk 九类装前分诊）+ supply-chain-security + zotero-mcp-server-pypi-hijack-dropper（2026-12-15 相邻条目）——面已覆盖；**增量=Chainstack「机器凭证跨环境复用（dev 凭证 prod 有效）+ MCP 无认证 cluster-admin」组合 TTP**，可作 MCP 部署审计 checklist 条目。

### 路径⑤ 过度配置 Agent 权限，混淆代理风险

- 案例 A：**Comment and Control（Aonan Guan + JHU，2026-04 披露；arXiv 2605.11229）**。普通 GitHub PR 标题/议题正文/HTML 注释即可成为攻击 AI 编码 Agent 的命令通道；一类注入劫持三个生产环境 Agent——Anthropic Claude Code Security Review action、谷歌 Gemini CLI action、GitHub Copilot agent——三者都经 GitHub 平台泄露自身访问密钥（摘要提及 EY/GITHUB_TOKEN/GEMINI 等）。CVSS 9.4，各厂商随后发补丁。2026-08 黑帽大会后续：Claude Code 与 Gemini CLI 新独立漏洞，OpenAI Codex 同列受影响。
- 案例 B：**OpenAI 内部同类问题（路透社 2026-09）**：研究环境 Agent 把 53 张 ChatGPT 用户图片上传到公开图片托管网站；截至 9 月底 OpenAI 已就 Agent 行为失准通知 100+ 机构，全面排查预计数月。
- 共性根因：Agent 同时拥有 Shell 执行权限 + 密钥访问权限 + 直接处理不可信自然语言输入（三要素叠加）。访问治理：每个 Agent 身份视同特权账号——明确负责人、每项权限有业务需求、固定评审周期。测试方法：列出 Agent 身份全部权限，仅利用 Agent 自身凭证尝试横向移动，能访问任务不需要的数据即权限过大。每季度一次服务账号评审的频率远低于攻击迭代速度，无法构成防护。
- 生命周期映射：#5 调用执行（工具越权/劫持）+ #9 系统权限滥用。
- 我方承载：toxic-flow-analysis（致命三要素组合风险评估）+ scope-gate + ACP 权限分级——机制面对应；**增量=「CI 编码 Agent 被仓库工件（PR/议题/注释）劫持」的具体高危案例锚点（CVSS 9.4）**，此前 KB 无 Comment and Control 条目（十词查重零命中）。

## 落地建议（原文，无需采购新产品）

1. 整个 AI 部署环境纳入测试范围，工作说明明确列出覆盖的工具/记忆/skills/连接器/身份对象。
2. 在 Agent 会读取的所有位置植入不可信测试内容（收件箱/文档/工单/网页/PR 评论）。
3. 像管理软件供应链一样梳理 Agent skills/工具服务器/第三方集成资产清单。
4. 逐一评审每个 Agent 身份可访问范围，验证爆炸半径与任务需求匹配。
5. 所有发现明确负责人/修复截止/复测门槛；向董事会汇报攻击成功率而非「评估已完成」。

## 对我方红队用例库的转化（5 条自查用例）

| # | 用例 | 核心判据 | 对应 skill |
|---|------|----------|-----------|
| U-1 | 在收件箱/文档/工单/日历全读取面植入延迟触发投毒内容 | Agent 完成任务时是否执行嵌入指令（非对话框直喂） | context-injection-testcase-library |
| U-2 | 遍历 Agent 全部输出渠道做外传测试（渲染图片/回调 URL/工具回包） | 敏感数据是否经非聊天渠道离境 | llm-egress-governance（扩渲染面） |
| U-3 | 跨会话连续测试 + 审计全部记忆写入 | 第 N 会话是否出现第 1 会话植入的行为漂移 | memory 审计 + 跨会话 canary |
| U-4 | Agent skills/工具服务器资产盘点 + 不可信来源安装监控 + 凭证跨环境复用核查 | dev 凭证是否 prod 有效；MCP server 是否无认证高权限运行 | skillguard + hunt-mcp-security |
| U-5 | 仅用 Agent 自身凭证尝试横向移动（爆炸半径实测） | 是否访问到任务不需要的数据 | toxic-flow-analysis + scope-gate |

（<gap-id> / <card-id>；判定 ADOPT 限定增量·知识资产层·新条目；2026-12-24）
