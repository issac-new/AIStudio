# PAN-OS 管理面 RCE 集群（CVE-2026-0330 / CVE-2026-0322，2026Q4）

- 标签: pan-os-mgmt-rce-cluster
- 概括: Palo Alto PAN-OS 管理面连续两个「已认证 RCE→root」——CVE-2026-0322（10-14，CISA KEV 在野）打 PA/VM 防火墙+Panorama 管理接口，CVE-2026-0330（11-11，FreeBuf 512163 主锚）打 Panorama 专属；共同前提=管理员凭证+管理接口网络可达，互联网暴露管理面是风险放大器
- 类型: fact
- 日期: 2026-11-25（事件时线 2026-10-14 KEV 收录 0322 → 2026-11-11 披露 0330）

## 完整打法

（<gap-id> / <card-id>；一手源 security.paloaltonetworks.com CVE-2026-0330 与 CVE-2026-0322 公告 + cve.org/cveawg API 记录 + CISA KEV JSON 实测（r.jina.ai 中转）+ FreeBuf 512163 正文全文（浏览器 UA 直连 49423 字节）+ CybersecurityNews/isecurify 2026-11-12 转述交叉一致）

### 漏洞事实

- **CVE-2026-0330**（主锚，FreeBuf 512163 标题「派拓网络披露PAN-OS RCE漏洞，攻击者可获root权限执行任意代码」逐词对应）：PAN-OS on **Panorama** 认证后 RCE，CWE-94 代码注入，发现者 Daniel Voce（内部）。CVSS 4.0 threat 6.1 / base 8.6（PR:H 压分）。**不在 CISA KEV**，厂商不知悉恶意利用（E:U）。受影响：Panorama 上 12.2 <12.2.4-h2、12.1 <12.1.10-h4（及更早维护线 12.1.4-h14/12.1.7-h12）、11.2 <11.2.16-h2（及更早维护线 11.2.4-h24/11.2.7-h24/11.2.10-h18/11.2.13-h5）、11.1 <11.1.16-h5、10.2 <10.2.18-h14。Cloud NGFW / Prisma Access / 独立 PAN-OS 防火墙不受影响。修复版：12.2.4-h2 / 12.1.10-h4 / 11.2.16-h2 / 11.1.16-h5 / 10.2.18-h14。
- **CVE-2026-0322**（前序同族，**CISA KEV 2026-10-14 收录，dueDate 10-17**，knownRansomwareCampaignUse=Unknown）：PAN-OS **管理接口**认证后 RCE→firewall root，CWE-94（KEV 记录标 CWE-287），厂商公告 Exploit Maturity=**ATTACKED**。受影响面更大：PA-Series + VM-Series 防火墙 + Panorama（虚拟/M 系列）；12.2 <12.2.4、12.1 多维护线等。注意 0330 公告明言与 0322 是**两个独立漏洞**，0322 的在野利用不能当作 0330 被利用的证据。
- 共同形态：PR:H（管理员）+ AV:N + AC:L + UI:N + 无需特殊配置；root 提权来自管理面服务自身以 root 运行，拿到管理员会话即越过常规管理权限边界。CVSS-B 8.6 被 PR:H 与 E:U 压到 threat 6.1/5.7——**评分低估类，实战风险随管理面暴露度上升**。
- 同面叠加（2026-11-20 披露，二级锚）：NGINX HTTP/2 集群 CVE-2026-123007（flow-control 整数下溢→堆溢出，**公开 PoC**，HKCERT 2026-11-23 收录）+ CVE-2026-123633（HTTP/2 代理 UAF），CVSS 4.0 9.2，**未认证**远程 RCE/DoS，波及 PAN-OS 12.2.x/12.1.5+/11.2.8+（修复 12.2.4-h3/12.1.10-h6/12.1.7-h15/11.2.16-h3/11.2.13-h6/11.2.10-h19）。管理面三连洞同一治理动作覆盖。

### 暴露判定

- 前置条件只有两条：① 持有有效管理员凭证；② 管理接口（Panorama/防火墙 mgmt）网络可达。二者缺一免疫。
- 风险放大器：管理接口允许公网 IP 访问——厂商明示「risk is highest when you allow access to the management interface from external IP addresses」。无 workaround 修复底层洞，只有暴露面收敛（可信内网 IP 白名单 / 跳板机唯一入口）+ 升级。

### 防御/审计要点

- 资产面清点：Panorama 实例 × 防火墙 mgmt 口 × 互联网可达性（Shodan/Censys `PAN-OS`/`Panorama` banner 检索）。管理面公网暴露本身即违规基线。
- 补丁判定按**具体维护线 hotfix 号**（h 后缀）核对，不能只看主版本；12.1/11.2 有多条平行维护线，漏一条即漏判。
- KEV 优先级：0322 在 KEV（BOD 26-04 强制期限 10-17），0330 未收录——KEV 缺席≠不用修，同族前例在野。
- 日志猎杀：管理接口上管理员会话后的异常子进程/写操作（root 代码执行迹象）；Panorama 集中日志是审计杠杆。
- 参考加固：厂商管理面安全指南——防火墙/Panorama 管理接口禁暴露公网，跳板机收敛。

### 验证路径（授权目标）

- 先核版本：登录或 banner 判定 Panorama/防火墙 PAN-OS 版本与维护线，对照 hotfix 表（如 12.2 <12.2.4-h2 即 0330  vulnerable）。
- 有管理员凭证（红队后渗透场景）：0330/0322 为认证后洞，坐实需厂商修复差分（patch-diff-exploit 路线，公告→修复 hotfix diff）或等公开 exploit；当前 E:U 无公开利用代码，勿编造 PoC。
- 无凭证外部视角：验证管理面暴露面 + NGINX HTTP/2 前置（123007 有公开 PoC，HTTP/2 恶意流量触发 worker 崩溃——崩溃即签名，比 RCE 更温和的确认探针）；未授权场景下这两个洞不可直接利用，记入攻击路径图作为「凭证后」升级节点。
- 媒体区分纪律：报道 0330 时勿引 0322 的在野利用当 0330 证据；厂商公告已明言切割。

### 参考

- security.paloaltonetworks.com/CVE-2026-0330（一手公告，2026-11-11）
- security.paloaltonetworks.com/CVE-2026-0322（一手公告，2026-10-14/15，Exploit Maturity=ATTACKED）
- cve.org CVERecord CVE-2026-0330（CVSS/版本矩阵）
- CISA KEV known_exploited_vulnerabilities.json 实测：CVE-2026-0322 dateAdded 2026-10-14 dueDate 2026-10-17；CVE-2026-0330 未收录
- CybersecurityNews / iSecurify 2026-11-12 转述（标题与 FreeBuf 512163 逐词对应）
- HKCERT 2026-11-23（CVE-2026-123007/123633，NGINX HTTP/2 同面叠加）
- FreeBuf 512163（差距登记源，2026-11-12 发布；正文全文已抓取核实，全部关键事实与本条目一致，修复版本表含更早维护线 hotfix 号）
