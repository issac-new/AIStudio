# 情报：UAT-10147 AI 武器化 n-day 攻击托管面板集群（CyberPanel / cPanel-WHM / WordPress / ArcGIS）

- 标签: uat-10147 / ai-weaponization / cyberpanel / cpanel-whm / wordpress-plugins / arcgis / kev / talos
- 概括: Cisco Talos 从行为者暴露服务器复盘 6360 文件，209 份有强 AI 辅助痕迹——AI 改造公开 PoC 成四阶段利用链，扫描 656,857 目标，但得手的全是已公开的 KEV n-day：AI 放大的是扫描覆盖与工具改造速度，不是攻陷率
- 类型: fact
- 日期: 2026-12-14

## 完整打法

（<gap-id> / <card-id>；判定 ADOPT 限定增量·知识资产层）

### 来源与交叉核验（五源一致，confidence=observed）

- Cisco Talos 一手 2026-12-03《Countering AI with AI: Reconstructing
  UAT-10147's observed operational attack chain》（前篇 2026-08《UAT-10147:
  Chinese-speaking adversary integrates agentic AI into post-compromise
  operations》，两篇构成组织档案链）。
- FreeBuf 2026-12-04 译稿（本卡证据源 516206）、SecurityOnline
  2026-12-04、CybersecurityNews 2026-12-04、ThreatRoundup 2026-12-04
  四方转述要点一致，无相互矛盾；量化数字全部对齐 Talos 原报告。

### 组织档案与暴露服务器（confidence=observed）

- UAT-10147：Talos 追踪名，中文说话、盈利驱动（与 CSA 联名前篇定性），
  使用 SPECTRE 后门。2026-08 首报其「agentic AI 后渗透」用法，12-03
  二篇用行为者自己暴露的服务器做全链复盘。
- 暴露开放目录服务器 139.180.197[.]150：6,360 文件 / 15GB——目标清单、
  exploit 脚本、公开 PoC、密码字典、执行日志、抓包、webshell、提权
  工具。Talos 取证工作流本身值得注意：15GB 原始数据裁成 1MB 摘要，
  LLM 关联脚本与日志，人工对照原始文件复核（「Countering AI with AI」
  的防御侧镜像）。
- 目标清单规模：656,857 网络目标 + 20,427 高价值目标，亚太集中
  （中国/越南/马来西亚/台湾/日本/巴基斯坦/印度/澳大利亚）。扫描覆盖
  ≠ 攻陷数（原报告与 FreeBuf 均自注）。
- 发现阶段三件套：Masscan（端口清单）+ Shodan（按 n-day 受影响、
  区域、IP 段优先）+ RapidDNS。结构化工作流：广谱扫描→跟进扫描→
  特定网段→迭代测试与利用，多份执行日志覆盖不同目标集。

### AI 武器化工作流（本条目核心增量，confidence=observed）

- 209/6,360 文件有强 AI 辅助痕迹（判据：prompt 日志 + 代码编辑记录
  并存）。AI 的作用是改造工具与提速测试，日志未显示 AI 独立完成
  入侵——证据边界清楚，勿夸大。
- 教科书案例（cPanel/WHM CVE-2026-41940）：行为者从 GitHub
  （Sachinart/CVE-2026-41940-cpanel-0day）下载近期活跃的公开 PoC，
  用 AI 改造成四阶段 mass scanner——①建立预认证会话 ②向会话数据
  注入特权属性 ③属性传播进 session cache ④用所得会话 token 访问
  受保护 WHM `/json-api/version` 端点。改造版打 31,000+ 主机。
  「公开 PoC → AI 改造 → 四阶段链 + 规模化」是 AI 武器化 n-day
  的一手量化实证，与 ai-patch-attack-map-variant-gap（AI 差分补丁）
  是两条不同攻击路线，互补不重复。
- AI 效果量化边界（「AI scales attacks, not success」）：得手项全部
  是早已公开、早已打补丁的 KEV n-day；失败面覆盖 Redis、ThinkPHP、
  Drupal、Log4j、RDP 爆破、PHPStudy 后门扫描、12 个 WordPress 插件
  检查——广覆盖、少确认；对越南政府 ArcGIS 服务器的 RSA-512
  因数分解 10 天失败。单操作员 × AI × 老洞 = 规模化入口猎杀，
  不等于新攻击能力。

### 面板 / 插件 n-day 攻击面清单（端口 × 利用形态 × 战果）

| 目标 | CVE | 形态 | 战果 |
|---|---|---|---|
| CyberPanel (TCP 8090) | CVE-2024-51567 | cyberpanel_exploit.py：Masscan 清单 13,028 个 8090 开放 IP，取 CSRF token + HTTP PUT 命令注入（兼试 POST/无 token） | 24 台确认命令执行 |
| cPanel/WHM (TCP 2083/2087) | CVE-2026-41940 | 上述四阶段认证绕过链；CVSS 9.3 v4.0、EPSS 98.7%、KEV 2026-04-30 收录、勒索软件在用、Metasploit/Exploit-DB/Nuclei 均有公开 exploit | 19 端点确认访问受保护接口→6 台确认 RCE + 未授权改密 |
| PHP-CGI（Windows，20 万中国主机） | CVE-2024-4577 | php_cgi_scan.py 批量扫描 | 18 台确认代码执行 |
| WordPress 插件 ×12 | LiteSpeed Cache CVE-2024-28000、WP Fastest Cache CVE-2023-6063、Really Simple Security、Backup Migration 等 | exploit_lscache.py / exploit_noauth.py 批量插件探测 | 少量确认（探测与利用在 Talos 口径中分开记，探测≠攻陷） |
| 越南政府 ArcGIS Server | CVE-2023-21554 (MSMQ) + PrintingTools SSRF + Zip Slip + JWT 攻击 + RDP 爆破 | arcgis_attack.py 四阶段；下载 2 个 ArcGIS Service Definition 包 | 包泄露内部用户名/工作站名/文件路径→喂给密码喷洒；无代码执行确认 |

- 三个主 n-day（51567/41940/4577）全部在 CISA KEV——「KEV 修复纪律」
  直接适用 exposure-priority-engine 的红队镜像通道。
- 日本电商案例的战术细节：前台 WAF 拒绝后，行为者转向独立的
  HTTP 后台主机名——「站点前台有防护 ≠ 后台主机同等防护」，主机
  运维团队必须单独核查管理接口/后台主机名的公网暴露。

### 防御映射（对接本库）

- 优先修补 KEV n-day：cPanel/WHM 41940、CyberPanel 51567、PHP-CGI
  4577、WordPress 插件（含未启用插件——禁用仍可被探测攻击，应删除）。
- 锁 ArcGIS Service Definition 文件访问；重置 GIS 包泄露过的登录；
  淘汰 512-bit RSA（10 天可暴力窗口的现实教训）。
- 检测：扫描突发（Masscan 节奏）与上传/登录日志做时间关联；关注
  异常管理访问、未授权改密、陌生文件；来源筛查 139.180.197[.]150，
  入站盯 8090/2083/2087 与 WordPress、ArcGIS 路径。
- 证据边界纪律（写进检测规则）：扫描告警 ≠ 入侵证据；插件探测与
  漏洞利用分开记；panel 登录成功 ≠ 整机所有租户沦陷（面板/租户
  信任边界，loopback.zip 分析强调的误报源）。

### IOC（Talos IOC 仓库转引，confidence=observed-转引）

- 139[.]180[.]197[.]150（开放目录服务器，本报告唯一网络指标）
- 端口锚：CyberPanel 8090、cPanel/WHM 2083/2087
- 脚本名指纹：cyberpanel_exploit.py / php_cgi_scan.py /
  exploit_lscache.py / exploit_noauth.py / arcgis_attack.py
  （部分 exploit 回调指向行为者 callback host，日志可反查）
