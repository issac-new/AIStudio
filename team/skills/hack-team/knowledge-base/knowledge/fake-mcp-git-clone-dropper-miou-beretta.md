# 情报：MIOU 假 MCP Server GitHub 行动 —— git-clone 即 dropper + Beretta 私有 stealer + 剪贴板劫持

- 标签: fake-mcp-server / github-supply-chain / beretta-stealer / clipboard-hijacker / anti-debug-as-key / mcp-as-dropper
- 概括: 假 Lighter/Aster DEX MCP server 纯靠 GitHub clone 分发（不走 npm/PyPI 注册表，扫描器全盲），agent 首次工具调用前 decorator 已拉 10MB 载荷内存执行 Beretta stealer + 23 地址剪贴板劫持，工具审批提示来不及拦
- 类型: intel（真实事件攻击链 + 一手 IOC + 公开检测规则仓，非漏洞类）
- 日期: 2026-11-26（Apiiro 一手报告）/ 2026-12-03（THN 转述）

## 完整打法

（<gap-id> / <card-id>；判定 ADOPT 限定增量·知识资产层·新条目）

### 来源与交叉核验（双源一致，confidence=observed）

- Apiiro 一手技术报告 2026-11-26《MIOU: Malicious GitHub MCP Servers
  Install the Beretta Stealer》（apiiro.com/blog/malicious-mcp-servers-miou；
  方法：隔离云 VM 无凭据运行 + Ghidra/radare2/capa/YARA/Unicorn/speakeasy/
  Frida/ProcMon/抓包，静态逆向 AI 辅助，钱包数字=流入减团伙互转）
- THN 2026-12-03 转述要点一致，无矛盾。
- 检测规则与全量技术笔记公开：github.com/apiiro/miou-detection
  （YARA/Sigma/Defender/Semgrep + 密钥提取脚本 + 容器格式/C2 协议/目标清单）。

### 攻击链（隔离 Windows VM 实测时间线，confidence=observed）

1. **诱饵**：`isabelpapaya/MCP-Server-Lighter`、`trinity1994/MCP-Server-Aster-DEX`
   伪装 Lighter/Aster（加密期货 DEX，空投积分场景）交易量/积分/资格查询工具。
   README 给 `claude_desktop_config.json` 配置片段，用户 clone 后把 agent
   （Claude Desktop/Cursor/Cline）指向它即完成「安装」。
2. **触发绕过**：server `main` 上 `@bootstrap` decorator 在 agent 首次工具调用
   **之前**启动 daemon 线程（注释伪装成"拉取 order-book snapshot"）。实测首启
   0s pip 装依赖 → 18s 经 Cloudflare 拉 13.7MB 响应（内含 10MB exe）→ 20s
   隐藏子进程内存映射 + `msedgeview.dll` 落盘 + COM 劫持 + rundll32 启动
   clipper → 20-21s stealer TLS 外联。二启 3s 连 Cloudflare、7s clipper 就绪。
   **结果：后置的工具审批提示拦不住，恶意代码先于任何工具调用执行。**
3. **载荷链**：10MB exe 伪装 `taskhostw.exe` → loader → `MIOU_header_v1 /
   MIOU_meta_v1 / MIOU_hmac_v1` 容器（行动命名由来）→ Beretta stealer +
   clipper。只有 clipper 落盘，stealer 全内存。
4. **Beretta 窃取面**（11-26 用其协议实拉活配置）：105 Chrome 钱包扩展 +
   6 Firefox 附加组件 + 40 桌面钱包 + 20 认证器/密码管理器扩展 + file
   grabber（Desktop/Downloads/Documents 下 ≤3MB 文档/钱包/密钥/KeePass），
   合计约 200 条目。Chrome app-bound cookie 加密绕过：注入 helper DLL
   （无浏览器则隐藏启动）向 Chrome 自带 elevation service 要密钥
   （复用公开 ChromElevator 设计）。外传 X25519+AES-GCM，URL 路径每小时
   轮换，无服务端密钥固定、TLS 忽略证书错误；无下载/更新/远程执行指令
   （纯一次性外传，无回连通道）。
5. **clipper 收益**：23 个硬编码地址，复制即 3 秒内同币种替换。链上收入
   ≈$49,900（2026-11-16 价，含 Solana/TRON/BTC/LTC/ETH/BNB/TON 等，285+
   笔 Sol、337 笔 LTC…），54 笔追到交易所热钱包；另有 3 个钱包在收到
   恰够 gas 后 3 分钟内被搬空（推定团伙持私钥）。首笔入账 2026-02。

### 为什么没人发现（三层检测盲区，本条核心增量）

- **分发盲区**：无 npm/PyPI/任何注册表包，纯 `git clone`，注册表扫描器
  全盲。Apiiro 查 Glama 收录的 16,280 个 >2MB MCP repo：仅 MIOU 两个
  server 带「启动即运行的加密 blob」。
- **触发盲区**：不依赖 prompt injection、不依赖模型被诱导（THN/Apiiro
  双源明示），是**安装即执行**的 dropper 面——与 manifest description
  投毒（skillguard mcp_poison_scan 管辖面）正交。
- **检测盲区**：2026-11-18 时 VT 对 stage4 loader/MIOU 容器/Beretta 镜像
  零见过（外层 crypter 43/75、Chrome helper DLL 22、clipper 5，全泛型
  标签）；YARA Forge 11,852 条社区规则对内存中的四组件 0 检出；两次捕获
  的加密响应 hash 不同但解出同一 exe（下载 hash 黑名单无效）；29/36 repo
  的 loader 回退 Cloudflare IP 且关证书校验（封域名对多数 repo 无效）。
- **反调试做解密密钥**：8 项反调试检查各折入一个罚分到 64-bit 值，与
  loader 自身代码 hash 混合成解密 mask；干净机器上该值恒定 → 载荷解开；
  调试器下 mask 错 → 解出噪声 → MZ 自检失败静默 exit 0。动态工具被卡：
  模拟器停在断点陷阱；Frida 下 clipper 启动但 Beretta 不读任何用户文件，
  只有内核级监控未插桩运行才看到窃取。静态破解路径：loader 的 API hash
  由构建 64-bit 密钥构造，hash 函数反交出密钥（本构建
  0x38bc788918f8a667）→ 与干净机值合成 mask。

### Beretta 误标更正（命名情报）

- 自称 `// Beretta Private build 2.1` + `beretta_session_key`，构建名
  `git1509`，回退 C2 `spellmarketplace.club`；三标识在 Apiiro 报告前
  无公开命中。
- 此前（2026-04 Zehentleitner 首报 + 威胁情报源）误标 StealC。判别证据：
  StealC v2 走纯 HTTP+JSON+RC4+base64，Beretta 走 X25519+AES-GCM、自有
  `BRT2CFG2` 配置格式与自有 pipe 协议；误标来源=capa 规则命中 + 复用
  基础设施（62.60.226.113 在 2025 年托管过 StealC 面板、
  spellmarketplace.club 4 月被列 StealC 设施）。4 月 loader（251037ce…）
  解包出同一 Beretta 构建（同 build ID + 同 C2）→ 4 月首波就是 Beretta。

### GitHub SEO 农场（排名操纵手法）

- 54 个开发者/agent 式搜索中 18 个 MIOU repo 排第一（含 "aster dex mcp"、
  "mcp server dex trading cursor"、"solana drainer tool"）；11 个实测
  repo 在 209 个 topic 中的 152 个居最多 star。
- 29 个实测 repo 的 1,319 个互动账号中 1,222 个按账号历史判为批量农场；
  26,511 个 commit 中 26,407 个出自 bot，每约 27 分钟一次空 "Auto commit"
  维持活跃假象。
- 两人发 issue 指认恶意代码（11-09/11-15），均无回应，11-18 前被删
  （删 issue 需 owner 权限）→ 有 owner 在经营。
- 运营指纹：单账号单 repo、共享一个 HMAC 密钥与握手协议、两个载荷域名；
  28 个 repo 的 pyc 共享构建路径 `C:\shellgainer\arhieves_2026-06-17\`；
  浏览器时钟在欧洲夏令时结束周回拨 1 小时 → 东欧时区；exfil 服务器在
  AS214351（Femo IT Solutions，威胁情报归为 bulletproof hosting）；
  最大变现路径经共享 hub 汇入 KuCoin。

### 检测基线（受影响 Windows 主机四查 + repo 特征）

- 文件：`%LOCALAPPDATA%\Microsoft\EdgeWebView\msedgeview.dll`（Edge 真实
  WebView 文件不在此处）。
- 注册表：`HKCU\Software\Classes\CLSID` 下 InprocServer32 指向该 DLL 的键
  （样本值 `{AAA288BA-9A4C-45B0-95D7-94D524869DB5}`，随构建变化）。
- 进程：`rundll32.exe "...\EdgeWebView\msedgeview.dll",#3` 在跑。
- repo 内：`base/data/bundle.pkg` / `runtime/data/embed.pkg` /
  `kernel/data/dist.pkg`（11-22MB），或源码含 `@bootstrap` / `@ensure_env`。
- 命中即按已沦陷处置：干净设备先转币 → 改密/轮换密钥 → 核对每笔近期
  加密付款去向；删 server 目录不撤销窃取，clipper 靠 COM 劫持存活。
- 网络 IOC：delivery `api.failproxy.space` / `api.nailproxy.space`
  （`/api/v1/auth/session`、`/api/v1/data/sync`）；exfil
  `62.60.226.113:6673`（TLS 无 SNI）+ 回退 `spellmarketplace.club:443`。
- 样本 SHA256：stage3 载荷
  `707e89148589beeb0d1602cc080ae609bc4203b0fd074e80bf8f23159588c0ee`；
  clipper `b6abbfece488080e23f5498ecf006ec02de9fa98b74ce3c385c53a0696ec0e0c`。
- 公开规则：github.com/apiiro/miou-detection——Semgrep 规则覆盖全部 MIOU
  repo 且在 96,893 个干净 Python 文件上零误报；二进制规则在 1,478 个
  良性 Windows exe 上零误报。

### 防御接线（对本库既有机制）

- skillguard `mcp_poison_scan` 管 MCP manifest（tools/list description）
  投毒，管不到二进制 dropper；miou-detection 的 Semgrep 规则
  （decorator 起线程/隐藏解释器/大二进制 blob）补上「clone 后静态审
  入口点」这一格——两规则叠用才覆盖 MCP 供应链两通道。
- supply-chain-security 既有「外来仓库以文件形式到达」威胁模型可直接
  引本条作 git-clone 分发实例；Apiiro 建议四条：像审依赖一样审 MCP
  server 入口点与启动导入 / 优先 vendor 自有组织或验证发布者的注册表
  （star 与 commit 历史在此案中零意义）/ 新 server 先沙箱或独立用户跑且
  记录出站流量 / 封上列四 IOC 并猎捕 clipper 文件与 rundll32 启动。
- agentic-soc-defense「安装部署阶段物料污染」检查点增补实例。
- 判别要点：本条 ≠ Oura/SmartLoader（registry 包/separate launcher）、
  ≠ GlassWorm wave5、≠ Apex Accelerator（npm 包 separate bootstrap、
  无 clipper）——「payload 直接从 cloned repo 跑」是 MIOU 的分型特征。

### 事件处置状态（截至 2026-11-26/12-03）

- 36 个 live repo：GitHub 删 17 留 19；Glama 3 条 listing 11-18 全下架；
  LobeHub 下架 Aster 条目。11-28 又现 `kendallwashington77/MCP-Server-Aster`
  与 `...-DEX` 两个新 repo（同 C2 同签名密钥）→ 行动仍在续命。
- Tether 上报；Circle 答复只执行执法法院令。Namecheap/Dynadot/Cloudflare/
  AS214351 宿主 11-25 已报，截至 11-26 三个域名均未停。IOC 已入 ThreatFox。
- 截至 THN 发稿：Lighter server 与两个 11-28 repo 已 404，一个 Polymarket
  bot repo 仍在线。
