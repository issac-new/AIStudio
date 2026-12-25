# ARTEX 韩国银行战役 Hunt.io 取证：19 个 Claude Code skill 武器库与多模型路由链

- 标签: artex-korea-banks-claude-skills
- 概括: Hunt.io 从 ARTEX 控制台 pivot 到香港跳板机开放目录，回收 19 个自定义 Claude Code skills（147 次调用）+ 多模型路由 shim 链，实证真实攻击者以官方 coding agent 生态作战韩国 7 家金融机构外围系统
- 类型: fact
- 日期: 2026-12-16

## 完整打法

（<gap-id> / <card-id>；判定 ADOPT 限定增量·知识资产层）

**事件档案**（五源交叉核验：Hunt.io 一手博客 + Cyber Security News 12-04 + freebuf 516212 中文转述 + Security Affairs / Gurucul / RedTeamDaily 转述标题级一致）：

- **战役本体**：2026-09 底-10 初，7 家韩国金融机构经互联网可达**外围系统**被入侵——金融经纪人用的贷款进度查询服务 + 银行员工移动办公支持系统（非网银主站）；约 66,000-67,000 人、~2,200 家企业受影响，泄露个人/就业/收入/贷款信息。CrowdStrike 2026-10-07 报告 + Genians Security Center（GSC）10-12 报告归因 ARTEX（中国开发、AGPL-3.0 开源自主渗透框架；GitHub 仓库与 Docker 镜像 10-11 被移除，fork/镜像仍流传——与 agentic-tool-fingerprint 家族 roster「已闭源下架，归档副本流传」一致）。
- **归因口径**：CrowdStrike 中置信度——单一中文操作者个人、经济动机、非成熟威胁组织；主模型 DeepSeek V4.1 Flash，备份 GLM 5.3（Zhipu）+ Grok 4.6，经分销域名 xcai[.]pro 接入。
- **基础设施**：38.244.50[.]120 = ARTEX 控制台（AS174 Cogent，洛杉矶，38.244.48.0/21；:8000 开放目录 23 文件 6.69MB，AttackCapture 8-22 记录；:18899 控制台自 8-18 可见——fingerprint 类别 12 已收录）；23.248.226[.]250 = 香港跳板机（AS138415 Yancy Limited / RedLuff，Tung Chung；:18099 开放目录 42 文件 105MB，9-26 最后记录；AttackCapture 三次恶意开放目录警告 9-05/9-26/10-05；:8001 存 JNDI/LDAP 利用环境目录）。
- **关联判定方法学**（Hunt.io 明示）：单一 IP 重合/页面标题匹配只能推测，本案靠跳板机上多文件**独立指向**控制台（.secrets 的 JUMPHOST 字段 + 三个 sshpass 脚本全部引用 38.244.50.120）完成证实——基础设施 pivot 归因的强度分级范式。

**19 个自定义 skill 武器库**（.claude.json 使用计数记录，共 147 次调用；是可复用指令集而非 19 个独立漏洞利用程序）：

| # | skill | 用途 | # | skill | 用途 |
|---|---|---|---|---|---|
| 1 | code-audit | 审计源码与应用配置 | 11 | tg-miniapp | 测试 Telegram 小程序 |
| 2 | recon | 目标枚举与资产发现 | 12 | apk-download | 下载目标 APK |
| 3 | web-inject | 注入载荷测试 Web 工作流 | 13 | oversea-cloudphone | 海外云手机开通 |
| 4 | hae | Web 资产清点暴露面映射 | 14 | b2-archive | 证据归档 Backblaze B2 |
| 5 | cloud-phone | 租用云手机实例管理 | 15 | decompile | APK/二进制反编译 |
| 6 | xingjie-cloudphone | 星界云手机服务控制 | 16 | apk-internal-hunting | 反编译 APK 搜内部接口与暴露凭证 |
| 7 | hemax-adb | ADB 自动化操作云手机 | 17 | attack-variants | 漏洞利用载荷变体生成 |
| 8 | js-api-mining | 网站 JS 提取内部 API 调用 | 18 | file-ssrf | 文件处理功能 SSRF 测试 |
| 9 | waf-bypass | WAF 绕过测试 | 19 | payment-logic | 支付与充值业务逻辑测试 |
| 10 | web-auth | 登录流程与认证绕过检测 | | | |

**运营工件取证面**（跳板机回收，检测/取证价值最高）：

- `.claude.json`：harness = Claude Code base **2.1.221**，8-04 起 **510 次启动**，19 skills 逐个使用计数（合计 147）——skill 武器库的用量画像。
- `.secrets` + `.secrets.bak-20260911`：中文运维注释「凭据唯一来源；权限600；不要在会话中粘贴明文；需要时只读特定行」（行为者运维纪律即取证锚点）；字段含 JUMPHOST root 密码、ZAI_KEY（智谱 GLM）、RELAY_KEY（OpenAI 兼容中转）、WEBSHARE 凭据。
- 三个 sshpass 脚本：local-boot.sh（开机恢复反向 SSH 隧道，本地 :8100 转发 + sing-box 中继 :11050）/ tunnel-watchdog.sh（:22222 隧道守护，远端 :48989 只读 Dufs 文件服务）/ **sync-memory.sh（把本地 memory 目录 Markdown 同步到跳板机 5 个路径，并调整 grok/gemini 账户目录属主）**——agent 工作记忆落盘+跨机同步是运营必需，成为新取证锚点。
- **多模型路由 shim 链**：Claude Code → CCR（Claude Code Router 开源项目，:3456）→ direct[.]xcai[.]pro → DeepSeek V4.1 Flash。ds-models-shim.py 专修 /v1/models 对非 Anthropic 后端 404 的兼容问题（拦截该端点返回自造模型列表 deepseek-v4-pro/deepseek-flash，其余转发 api.deepseek.com/anthropic）；xcai-effort-shim.py 给每个请求注入 reasoning_effort 字段（操作者文档：否则 xcai 后端跳过推理阶段）；local-boot.sh 隧道名 grok2api + sync-memory.sh 的 grok/gemini 账户目录 = 多后端架构的旁证。
- `.secrets-cashin-test-accounts`：3 个自注册账户 JWT（cash-in 充值 API），注释自称 9-12「授权自建测试」——IDOR 测试路径，与 Genians/CSN 描述的韩国贷款/查询服务攻击手法一致（bola-session-detection 同构）。
- 代理面：100 代理身份初始样本中 79 个唯一出口 IP（26 美国/9 荷兰居前），154.201.79[.]246:443 代理服务——仅封少量 IP 不可拦截。
- TLS 证书 SHA-256 C7A884AFCD7F…（颁发组织 ARTEX）+ HTTP 标题「ARTEX – 自主渗透测试控制台」= 指纹查询面（fingerprint 类别 14 已有家族检索式可承接）。
- 另回收 Linux 提权漏洞利用与加密货币材料，与银行入侵直接关联未确认。

**教义（本条核心增量，可迁移）**：

1. **harness≠model 取证纪律**：会话记录出现 Claude Code 只证明处理会话的软件层，不能归因底层模型供应商（本案后端全程 DeepSeek/GLM/Grok）。事件响应与资产测绘里「发现 Claude Code/.claude 目录」≠「使用 Claude 模型」——归因报告必须分层表述。
2. **skill 武器库 = 静态检测面**：官方 harness + 自定义 skills 的攻击形态与 bespoke harness（类别 13 Operation Snowball 的 fofa-recon/gogo-intranet 内置技能名）构成两类 skill 指纹面；.claude.json 使用计数/510 启动数/机器名等工件可做行为者画像。19 个 skill 名即蓝队可用指纹（文件名/目录名/进程参数层）。
3. **外围资产面打法**：7 家机构全部经互联网可达的外围系统失陷（贷款查询/员工移动办公），无一是网银主站——金融防护范围必须覆盖非核心互联系统；排查顺序：公网可达性 → 敏感记录访问控制 → 跨大量账户的重复查询日志。
4. **agent 记忆跨机同步工件面**：sync-memory.sh（memory Markdown → 跳板机 5 路径 + 远端只读 Dufs）说明 agent 运营的记忆目录结构、同步脚本、文件服务三件套都是新取证锚点（agentic-soc-defense 防线视角：攻击者侧记忆管理即攻击面）。
5. **多模型路由供应链指纹**：CCR+模型发现 shim+/v1/models 404 兼容补丁+reasoning_effort 注入+分销域名 = 「西方 harness + 国产模型后端」的完整可检测链——非常规本地代理 shim 进程与未知 /v1/models 劫持是检测点。
6. **开放目录扫描历史回看的实战实证**：AttackCapture 三次历史警告（9-05/9-26/10-05）支撑类别 12「短命目录须用扫描历史回看」教义——本条是该方法学在真实战役归因中的运用范例。

**库内覆盖对照（本卡 grep 实测，19 词）**：ARTEX 工具/漏洞面已覆盖（fingerprint 类别 1-16 家族 roster/微软滥用/EU Commission/瑞士 NCSC；GHSA-9fqx 提示注入 RCE 条目 <gap-id>；类别 12 已有「CrowdStrike 韩国金融 actor 因 .claude 目录暴露被抓，38.244.50.120:18899」锚点）。但 **23.248.226.250 / xingjie / hemax / cloud-phone / apk-internal-hunting / payment-logic / js-api-mining / tg-miniapp / b2-archive / web-inject / Hunt.io / 韩国银行 / Grok 4.6 全库零命中**——19 skill 武器库清单、147 调用日志、香港跳板机、多模型路由 shim 链、战役外围资产面角度五点全零，本条补齐。

**关联面**：agentic-tool-fingerprint（类别 12/13 指纹互补；skill 名清单可作 rules.json 新锚点——落地拆后续卡）；agentic-soc-defense（六层防线——「攻击者用官方 coding agent 生态作战」实证）；redteam-agent-injection（本条+GHSA-9fqx 条构成 ARTEX 正反两面）；bola-session-detection（cash-in IDOR 测试账户）；miniprogram-security（tg-miniapp skill = Telegram 小程序测试面同构）；android-apk-hunt / wih-secret-hunter（apk-internal-hunting 与本集群技能同构——真实攻击者用同构打法，反向验证技能设计）；unauth-path-key-hunt（.secrets 暴露=开放目录密钥猎杀实例）。

**证据与纪律**：Hunt.io 一手博客（web_search 后端回传全文级细节：工件名/脚本功能/路由链/端口/AS 归属）+ CSN 12-04 全文 + freebuf 516212 全文（HTML 存 <gap-id>/evidence/）+ Security Affairs/Gurucul/RedTeamDaily 标题级一致——五源交叉。关键数字（7 机构/66,000-67,000 人/2,200 企业/19 skills/147 调用/510 启动/Claude Code 2.1.221）多源一致。Hunt.io 原文页面未直接抓取（夜间通道境外直连受限，经搜索后端摘要回传），已在报告口径标注。**limitations**：147 调用≠成功攻击次数（Hunt.io 明示）；skill→具体银行映射日志未记录；攻击者对各机构的初始入侵路径未证实（Hunt.io 自述）；Linux 提权/加密货币材料关联未确认；66,000-67,000 为通报估算非核实受害者统计（CrowdStrike 未确认机构总数）。IOC 时效：IP/域名沿 fingerprint 类别 9 短命 IOC 纪律仅作调查锚点，不入长期指纹；TLS 证书指纹与 skill 名单可长期。已通报相关国家 CERT（Hunt.io）。
