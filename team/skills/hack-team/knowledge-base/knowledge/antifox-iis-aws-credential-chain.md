# AntiFox AI 渗透平台 IIS→AWS 凭证窃取链与「工具在场≠工具执行」归因纪律

- 标签: antifox-iis-aws-credential-chain
- 概括: Arctic Wolf Labs 取证：攻击者以托管在阿里云的 AntiFox（可自托管中文 AI 渗透测试平台）基础设施关联多起 IIS 入侵——w3wp.exe 落盘 ASPX webshell 收割 web.config/备份/日志凭证→AWS 侧 30 分钟切换多身份数百请求 GetSecretValue 拿到生产密钥→S3 读取/复制/删除；报告明示证据不能证明 AntiFox 本身执行了入侵
- 类型: fact
- 日期: 2026-12-17

## 完整打法

（<gap-id> / <card-id>；判定 ADOPT 限定增量·知识资产层）

**事件档案**（证据等级：FreeBuf 516587 全文直抓 observed；一手源 Arctic Wolf Labs 2026-11-10 报告未直接核验=derived 转述口径；limitations：单转述源、初始入侵漏洞未明确、AWS GetSecretValue 密钥内容与 S3 受影响数据总量未披露）：

- **工具定性**：AntiFox = 可自托管的**中文开源 AI 渗透测试平台**（Arctic Wolf 明确：非攻击者植入 IIS 服务器的恶意程序）；被攻陷服务器上发现的恶意文件是 **Webshell**，不是 AntiFox 本体。控制台基础设施托管在阿里云（去威胁化源 IP 47[.]79[.]4[.]33 / 8[.]208[.]101[.]210）。
- **IIS 侧攻击链**：端点记录显示 IIS 工作进程 w3wp.exe 异常创建 ASPX Webshell 并执行 OS 命令（区别于内存马：**落盘**）；后渗透=搜索 web.config / 备份文件 / 日志文件读取应用配置与数据库连接字符串 → 复制配置与日志到 **Web 可访问上传目录**（外部可直拉=二次泄露面）→ 尝试用应用配置内凭证连内部生产数据库（是否成功未确认）。
- **AWS 侧攻击链**：请求来自合法 IAM 用户 + 被冒用的 EC2 角色；单起事件约 30 分钟内切换多个 AWS 身份发送数百条请求，绝大多数被权限策略拦截，但**一条 ListSecrets→GetSecretValue 成功**拿到生产环境密钥；另对 S3 执行独立读取/复制/删除（ListBuckets→ListObjects→HeadObject/GetObject 序列）。SDK UA：Boto3/1.43.125、Botocore/1.43.125。
- **归因判读纪律（核心教义）**：Arctic Wolf 明示现有证据**不能证明 AntiFox 本身直接入侵了 IIS 服务器**，也不能证明所有 AWS 凭证都来自被攻陷 Web 服务器；部分活动起点=通过未知渠道获取的**有效 AWS 凭证**。「基础设施中发现某款 AI 测试工具 ≠ 所有攻击操作由该工具执行」——与 CyberStrikeAI Agent 滥用案例先例一致；归因须区分**工具在场/工具曾用/工具执行**三态（同库 artex-huntio 条目的 harness≠model 取证纪律互为镜像）。

**IOC 清单**（FreeBuf 转述口径，IP/域名均去威胁化 [.]，还原仅限 MISP/VT/企业 SIEM 受控平台）：

| 类型 | 值 |
|---|---|
| 源 IP（阿里云） | 47[.]79[.]4[.]33、8[.]208[.]101[.]210 |
| 界面标题 | AntiFox — 自主渗透测试控制台 |
| Banner 哈希 | c370d03542ed2ec696f7337940b14652e98e9bab |
| 端口 | TCP/8787 |
| 进程链 | w3wp.exe→cmd.exe / powershell.exe / where.exe；cmd.exe→whoami.exe / icacls.exe |
| 文件特征 | <上传目录>*.aspx、pwn*.aspx、cfg*.txt、wc*.txt、el*.txt |
| AWS API 序列 | ListSecrets→GetSecretValue；GetCallerIdentity→ListBuckets；ListBuckets→ListObjects；ListObjects→HeadObject；ListObjects→GetObject |
| SDK UA | Boto3/1.43.125、Botocore/1.43.125 |

**检测与处置基线**（Arctic Wolf 建议，蓝队可直接落地）：

1. IIS 侧排查两类异常：w3wp.exe 意外启动命令行 shell；Web 可访问上传目录新增 ASPX 文件。
2. 命中即隔离服务器；重建前完整保留 IIS 日志、端点记录、Web 根目录文件（证据保全优先于清障）。
3. 排查应用配置/备份/日志中泄露的密钥（React2Keys 先例：调查范围不能止于第一台失陷服务器）。
4. AWS 侧：Web 服务器时间戳 ↔ CloudTrail 逐条比对；排查陌生 IP 切换多身份；**同时审计被拒绝和成功执行的请求**（被拦请求也是失陷信号）；吊销访问密钥与会话、轮换全部泄露密钥（easyDNS 先例：不能只确认密钥存在，要核查密钥执行过哪些操作）。
5. 开启 S3 对象级日志（CloudTrail data events）明确文件级操作主体。

**集群机制对照**（增量=知识资产层，机制面已有同构承载）：

- **指纹承接**：agentic-tool-fingerprint 家族 roster 可直接收录 AntiFox 三要素指纹（界面标题「AntiFox — 自主渗透测试控制台」+ banner SHA1 c370d03… + TCP/8787）——与 ARTEX 控制台（38.244.50[.]120:18899，界面标题「ARTEX – 自主渗透测试控制台」）构成**同标题模式的两个独立工具**，检索「自主渗透测试控制台」= 中文 AI 渗透平台家族查询面。
- **云 secrets 测试项承接**：llm-redteam agentic-rt-checklist 已有「agent 身份能否读云 secrets store（List secrets→GetSecretValue）」测试项——本条把攻击者实测序列（GetCallerIdentity→ListBuckets→…→GetSecretValue 五组）补为其蓝队对应面。
- **家族情报线**：artex-prompt-injection-rce（ARTEX 工具自身漏洞）+ artex-huntio（ARTEX 武器库取证）+ 本条（AntiFox 基础设施滥用）=「可自托管中文 AI 渗透平台被攻击者基础设施化」第三锚点；共性=控制台自托管暴露公网即可被外部取证 pivot（Hunt.io 从 ARTEX 控制台 pivot 成功在前，Arctic Wolf 溯源 AntiFox 阿里云基础设施在后）。
- **全库 grep 覆盖矩阵**（2026-12-17，hack-team 根库 *.md/json/yaml/py/sh）：AntiFox/anti-fox/Arctic Wolf/w3wp/web.config/icacls/ListSecrets/CloudTrail/GetCallerIdentity/ListBuckets/TCP-8787（端口语义）/Agent滥用/AI测试工具/自托管渗透 17 词零命中；「自主渗透测试控制台」仅 1 命中=ARTEX 条目界面标题（非 AntiFox）；webshell/aspx 命中均为通用索引与 .NET 实录（无 IIS w3wp 进程链角度）。

**红队验证路径**（供 exploit 团队授权评估时参考）：IIS 侧=审计 w3wp.exe 子进程创建（Sysmon EID 1）+ 上传目录 aspx 落盘监控；AWS 侧=按五组 API 序列在 CloudTrail 中做序列匹配 + Boto3 UA 基线外告警 + 「被拒绝请求占比骤增」作为凭证滥用前置信号。

**关联**：artex-huntio-19-skills-korea-banks（harness≠model 取证纪律）· artex-prompt-injection-rce-ghsa-9fqx-7xv3-gj58（ARTEX 工具漏洞）· llm-redteam agentic-rt-checklist（云 secrets 测试项）· agentic-tool-fingerprint（指纹承接）
