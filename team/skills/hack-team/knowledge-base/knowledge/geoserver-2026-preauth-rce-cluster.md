# GeoServer 2026-11 预认证 RCE 集群（Eye 3 步链 + CryptoCat 5 步链，在野利用 + CISA KEV）

- 标签: geoserver, wfs-getfeaturebyid-xinclude, rememberme-static-key, pass-the-hash-cookie, jdbc-load-extension, x-wfs-prefix-bypass, preauth-rce-chain, cve-2026-120705, cve-2026-129243, cisa-kev
- 概括: GeoServer 3.0.2/2.28.6/2.27.7（2026-10-19 发布修复，11-23 公开细节）一次修 7 CVE；两条独立发现的未授权 RCE 链——Eye Security 3 步链（CVE-2026-120705 WFS GetFeatureById 查询模板转义不足→注入 XInclude 任意文件读 users.xml+security/config.xml → CVE-2026-129245 remember-me 静态签名键 'geoserver' 伪造管理员 cookie，pass-the-hash 无需破解口令 → CVE-2026-120704 管理员注册 SQLite JDBC load_extension() 加载上传 native 库 RCE，Linux/Windows 双平台实证）与 CryptoCat 5 步链（CVE-2026-129244 路径泄露 → CVE-2026-129243 服务名前缀 x/WFS 绕过授权 → 120705 → 129245 → CVE-2026-129242 JDBC 用户/角色服务 HSQLDB 反序列化 RCE）；默认配置即可打、全球 3000+ 暴露实例；watchTowr 蜜罐 11-25 观测在野探测（创建 stored query→验证→即删），CISA 11-27 将 120705+129243 入 KEV（FCEB 限期 11-30）
- 类型: intel（真实事件攻击链 + 7 CVE 集群 + 双链对照 + 披露动力学）
- 日期: 2026-11-23（细节公开）~ 2026-11-27（KEV）；2026-12-08 收录

## 完整打法

（<gap-id> / <card-id>；判定 ADOPT 限定增量，知识资产层）

一手源（r.jina.ai 中转抓取实测 200，快照在本卡 workspace evidence/）：
- THN 2026-11-25 专题 `thehackernews.com/2026/11/hackers-exploit-two-geoserver-flaws-as.html`
  （thn_20261125_geoserver_two_flaws.txt，双链综述+watchTowr 在野观测+KEV 转述）
- Eye Security labs 发现者原文 2026-11-24 `labs.eye.security/unauthenticated-remote-code-execution-vulnerability-in-geoserver/`
  （eye_security_geoserver_preauth_rce.txt，3 步链机制细节+披露时间线+AI 发现自述）
- CISA KEV alert 2026-11-27 `cisa.gov/news-events/alerts/2026/11/27/cisa-adds-three-known-exploited-vulnerabilities-catalog`
  （cisa_kev_20261127.txt，标题+日期锚定；KEV 行级原文未入快照，引用时以 THN 转述为准）

二手引用（未抓取，按需补）：CryptoCat 5 步链原文 `cryptocat.me/blog/research/analysis/geoserver_preauth_rce/`、
wallesonmoura XXE-to-RCE `wallesonmoura.com.br/2026/11/23/geoserver-unauth-xxe-to-rce.html`、
7 个 GitHub GHSA 公告（编号见下表）。

### 漏洞清单（7 CVE；修复版本 3.0.2 / 2.28.6 / 2.27.7，2026-10-19 发布）

| CVE | CVSS | 组件/修复包 | 机制 |
|---|---|---|---|
| CVE-2026-120705 | 8.6 | gs-wfs-core + gt-metadata | WFS GetFeatureById 标识符进查询模板转义不足 → XML 注入 → XInclude 任意文件读/SSRF（未授权） |
| CVE-2026-129243 | 8.8 | gs-ows | 服务名加前缀（x/WFS）绕过 OWS 服务安全规则（incorrect authorization） |
| CVE-2026-129245 | 9.2 | gs-main | remember-me 签名键硬编码默认值 'geoserver' → 伪造管理员认证 cookie |
| CVE-2026-120704 | 7.2 | gs-sec-jdbc | 管理员控制的 JDBC 配置 → load_extension() 加载 native 库执行代码 |
| CVE-2026-129244 | 6.9 | — | WFS stored query 异常泄露 data directory 路径 |
| CVE-2026-129242 | 8.6 | — | JDBC user/role 服务反序列化（HSQLDB 驱动 deserialize 存储值）→ 管理员 RCE |
| CVE-2026-76904 | 9.8 | — | 前序零日（2026-08 在野，独立事件，勿与本集群混引） |

GHSA 锚：120705=GHSA-39mw-5chv-jh47；129243=GHSA-rv5g-g2r9-58rj；129245=GHSA-hgm3-wq4h-8vvq；
120704=GHSA-wc3v-48j7-xf57；129244=GHSA-4v26-c537-jvxc；129242=GHSA-9wf2-fcgq-vxhq。

### Eye Security 3 步链（未授权 → RCE，默认配置，全支持版本 3.0.1/2.28.5 均中）

1. **文件读（CVE-2026-120705）**：WFS 2.0 stored query `GetFeatureById` 的标识符参数进入
   查询模板时转义不足 → 注入额外 XML 元素（含 **XInclude**）→ XInclude 型任意文件读。
   限制：内容须 XML 处理兼容，任意二进制未必可读。读到 `users.xml`（用户名+口令哈希）
   与 `security/config.xml`（remember-me 签名键）。
2. **认证伪造（CVE-2026-129245）**：GeoServer 口令为加盐 SHA256×100,000 迭代——但
   remember-me 功能 = f(口令哈希表示, rememberme 键)，键默认静态值 `'geoserver'` 且可经
   步骤 1 从 config.xml 提取 → **pass-the-hash**：无需破解口令即伪造管理员 cookie 换
   JSESSIONID。官方原话："Changing the key in security/config.xml does not help when the
   same file disclosure also reveals the key."
3. **RCE（CVE-2026-120704）**：管理员注册 JDBC 连接（Eye 实测 SQLite）→
   `load_extension()` 从已上传的 native 库执行代码；Linux 与 Windows 双平台实证。

### CryptoCat 5 步链（Rapid7 Jonah Burgess，2026-08-02 独立报告）

129244（stored query 异常泄露 data dir 路径）→ **129243（x/WFS 前缀滑过 admin-only
stored query 规则）** → 120705（saved query 中转义文本被还原为 live xi:include 元素 →
泄露 remember-me 键+管理员口令摘要文件）→ 129245（两值伪造管理员 cookie，不破解口令）→
**129242（JDBC user service 指向攻击者上传的 HSQLDB 数据库，捆绑驱动反序列化存储值执行
命令）**。

两链差异要点：Eye 链 RCE 原语是 SQLite `load_extension()`（120704）；CryptoCat 链 RCE
原语是 HSQLDB 反序列化（129242）。引用时不得混引（129242/129243/129244 仅属 5 步链）。

### 在野利用与检测锚点

- **watchTowr 蜜罐 11-25 凌晨观测**（Ganchev 原话）：多 IP 对全球蜜罐做 error-based
  探测验证漏洞存在——**创建 stored query → 检查是否创建成功 → 立即删除**。
  THN 该句将第二个 CVE 印为 129244，KEV 条目为 129243，引用时注意此转述瑕疵。
- **检测三锚**：① WFS GetFeatureById 请求体含 XInclude/`xi:include` 或实体编码特征；
  ② 审计日志中 stored query「创建后数秒内删除」序列（验证型探测指纹）；
  ③ remember-me cookie 签名异常（静态键 'geoserver' 签出的管理员会话）。
- **响应口径**（Ganchev）：公网暴露实例优先打 3.0.2/2.28.6/2.27.7；已暴露主机按
  凭证泄露+未授权访问+主机 RCE 三件套审计；不能立即补丁则收敛 WFS 暴露面。

### 披露动力学（AI 时代 patch-to-details gap，对红蓝双方都有操作意义）

- Eye Security 自述用 AI 发现这批洞；修复 10-19 发布但细节 11-23 才公开，窗口期内
  官方补丁可被差分反推——原话："a determined attacker with good models could do the
  same, especially with the official patch to diff against. That makes the gap between
  releasing a fix and publishing details riskier than it used to be."
- 同一批洞被 ≥3 组研究员独立命中（Eye / CryptoCat / wallesonmoura），AI 辅助漏洞研究
  时代同洞撞车成常态——蓝队补丁优先级窗口应按「补丁发布日」而非「细节公开日」计算。
- 与 KB `ai-patch-attack-map-variant-gap` + `patch-diff-exploit` S4b 补丁充分性判据呼应：
  本集群是「补丁先行、细节后置」的正面案例（厂商刻意压细节 5 周），与 Zyxel/N-able 的
  「补丁不充分」案例互补——补丁差分窗口期本身就是攻击面。

### 与 hack-team 既有能力对照（判定依据）

| 事件要素 | 既有承载 | 缺口 |
|---|---|---|
| GeoServer 历史 CVE | aboutsecurity-arsenal `references/vuln-index.md` 5 条索引行（CVE-2021-40822/2022-24816/2023-25157/2024-36401/2025-58360，**正文 playbook 未安装**，仅外部 WgpSec 仓索引） | 2026 集群零覆盖（grep 坐实 0 命中） |
| XXE/文件读 | deserialization-xxe（XXE 专项） | 无 WFS stored-query 模板转义不足→XInclude 形态（非经典 DOCTYPE XXE，是 XML 注入型） |
| 认证伪造 | hack-team/redteam-auth（JWT/OAuth/MFA） | 无 remember-me 静态签名键 pass-the-hash cookie 伪造形态 |
| Java 反序列化 RCE | deserialization-xxe（Java 专项） | 无 HSQLDB/JDBC user-role service 存储值反序列化 sink（129242） |
| 授权绕过 | testing-for-broken-access-control | 无服务名前缀（x/WFS）绕过 OWS 安全规则形态（129243） |
| 管理面/暴露面集群先例 | KB pan-os-mgmt-rce-cluster、nable-ncentral-4everable2shell | 地理空间数据服务器（政府开放数据面）新品类；**x/WFS 前缀绕过+pass-the-hash cookie+JDBC load_extension 三形态全库零覆盖（本条目补齐）** |

### 复用价值（同族迁移形状）

- **「低危文件读 → 密钥/哈希 → 认证伪造 → 管理面 RCE」四段链**是 Java 管理面产品通用
  升级路径：审计任何带 remember-me/签名 cookie 的产品，先查签名键是否硬编码/可提取，
  再查是否存在 pass-the-hash 等价物（cookie = f(口令哈希, 静态键)）。
- **服务名前缀绕过授权**（x/WFS）：对任何「按服务名匹配安全规则」的网关/分发层
  （OWS、SOAP 服务路由、API 网关 path-prefix 规则），前缀/后缀/大小写/编码变体
  应列入 broken-access-control 测试清单。
- **JDBC 连接注册 = RCE 原语**：SQLite load_extension / HSQLDB 反序列化 / MySQL
  客户端反序列化（既有知识）——管理员可配 JDBC 的产品一律按「认证后 RCE 候选」处理。

### 证据要求

复跑者应留：三件快照（本 workspace evidence/ 下 thn_20261125_geoserver_two_flaws.txt /
eye_security_geoserver_preauth_rce.txt / cisa_kev_20261127.txt）；CVE 编号/CVSS/GHSA
以 GitHub 公告逐字符核对；链步骤引用必须区分 Eye 3 步链与 CryptoCat 5 步链；
在野利用表述必须带「watchTowr 蜜罐观测」限定（非广泛爆发确认）；THN 转述中
129244/129243 印刷瑕疵已标注，不得照抄。
