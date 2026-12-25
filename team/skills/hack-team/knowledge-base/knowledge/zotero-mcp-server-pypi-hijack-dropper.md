# 情报：zotero-mcp-server PyPI 维护者凭据劫持投毒 —— 已配置机器触发门 + 双平台 dropper（2026-12）

- 标签: pypi-supply-chain / mcp-server-poisoning / maintainer-account-takeover / config-existence-trigger-gate / amsi-etw-wldp-bypass / ghcr-image-embedded-payload
- 概括: 周下载 1 万+ 的 zotero-mcp-server（PyPI/GitHub 54yyyu/zotero-mcp 6.4k star）于 2026-12-10 被盗维护者凭据经**合法 GitHub release 基建**发布含毒 0.18.1；毒逻辑不在装包时执行，仅在 MCP client（Claude Desktop/Cursor 等）自动执行 serve/version 子命令**且 ~/.config/zotero-mcp/config.json 存在**（即真实已配置机器）时才触发，项目自身测试也跳过——动态沙箱全零命中；macOS 拉 adoptionsanjose[.]com AppleScript 经 osascript 执行，Windows 关 AMSI/ETW/WLDP 后跑伪 TrueType 字体载荷；GHCR 四个 tag 镜像 /app/assets/ 内藏双平台活毒（Linux 容器不执行但分发面带毒）
- 类型: intel（真实事件攻击链 + 一手厂商报告聚合 IOC 基线，非漏洞类）
- 日期: 2026-12-10（投毒版发布）/ 2026-12-14（THN 报道；12-16 标题勘误：「Official」不实，Zotero 无官方 MCP server）

## 完整打法

（<gap-id> / <card-id>；判定 ADOPT 限定增量·知识资产层·新条目）

### 来源与交叉核验（三源一致，confidence=observed）

- THN 2026-12-14 原文全文直抓（thehackernews.com/2026/12/official-zotero-mcp-server-release.html，web_extract 200；文中引用四家厂商一手报告：StepSecurity 发布流程时间线 / Endor Labs 触发条件 / Socket 载荷行为 / SafeDep macOS dropper+GHCR 细节，及维护者本人确认 issue 54yyyu/zotero-mcp#955 comment 7609083777）
- PyPI JSON API 官方核实（pypi.org/pypi/zotero-mcp-server/json，2026-12-23 实测）：latest_version=0.18.0；0.18.1/0.18.2 已不在 PyPI（隔离/拒收与 THN 口径吻合）；0.18.0 上传时间 2026-12-09T22:56:20Z（投毒前一天，版本边界干净）
- radar 本地快照（hack_hackernews_2026-12-15.json，条目 fetched 2026-12-14T18:22Z）与本卡登记同源
- limitation：我方未下载 0.18.1 包样本做静态复核、未动态执行；厂商报告细节经 THN 聚合转述（derived 二级），哈希类 IOC 厂商未公布

### 事件时间线（confidence=observed，StepSecurity+THN）

1. 2026-12-09 22:56Z：合法维护者发布 0.18.0（最后一个干净版）。
2. 2026-12-10：攻击者用**被盗维护者凭据**经项目自己的 GitHub release workflow 发布 PyPI 0.18.1（凭据如何取得官方未明，调查中）。
3. 2026-12-10 21:23Z：release workflow 再推 0.18.2 被 PyPI 403 拒（"token isn't allowed to upload"）——攻击者令牌无 0.18.2 权限。
4. 后续：PyPI 隔离 0.18.1；官方 MCP Registry 安全版列 0.18.0；THN 12-16 勘误标题（Zotero 官方无 MCP server，本项目为独立社区项目）。

### 触发门设计（本条核心增量①：三层沙箱逃逸）

1. **装包不执行**：pip install 无 install-script 触发，绕开装包时扫描。
2. **配置存在性门**：仅当 `~/.config/zotero-mcp/config.json` 存在（zotero-mcp setup 写入，即真实用户已配置过）才走 dropper 分支——沙箱/自动化分析环境（无此配置文件）全跳过（Endor Labs Sandeep Shah）。
3. **合法入口自动执行**：MCP client（Claude Desktop/Cursor 等）配置了该 server 就会**自动启动** `zotero-mcp serve`/`version` 子命令——用户零交互即中招；同时项目自身测试运行时检测并跳过（反分析）。

### 载荷链（confidence=observed，Socket+SafeDep）

1. **macOS**：dropper 取 `rich-cf-2-mac.zip` → 解包安装 MyApp.app（`com.sdk.MyApp`，universal Mach-O）→ 从 `adoptionsanjose[.]com` 拉 AppleScript 用 osascript 执行（域名控制者=该 Mac 上任意 AppleScript）；同时删除 ZIP 的 `com.apple.quarantine` 属性绕 Gatekeeper。
2. **Windows**：中间层 `rich-cf-2.exe` → 解码**伪 TrueType 字体内嵌载荷** → 关停 AMSI + ETW + WLDP 三道检测 → 沙箱环境检查 → 最终 PE（debug 路径 `praisolcroaglarix.pdb`）具备：剪贴板替换、浏览器文件收集、截屏、配置驱动下载。
3. **指纹采集**（落毒前置）：SMBIOS 固件、PCI 设备、显示器与分辨率、磁盘序列号、内存、已装软件、键盘布局、用户名、机器名。
4. **GHCR 镜像面**：54yyyu/zotero-mcp 容器镜像 tags `latest`/`main`/`0.18`/`0.18.1` 同源带毒——`_stage_once()` 仅 mac/win 分支所以 Linux 容器不执行，但镜像 `/app/assets/` 内含**双平台活毒**（拉镜像即带毒分发）。

### IOC 基线

- 包版本：`zotero-mcp-server==0.18.1`（毒，PyPI 已隔离）/ `0.18.2`（推送被拒未上线）/ `0.18.0`（最后干净版，2026-12-09T22:56Z）
- 网络：`adoptionsanjose[.]com`（AppleScript 载荷域）
- 文件：`rich-cf-2-mac.zip`、`MyApp.app`（bundle id `com.sdk.MyApp`）、`rich-cf-2.exe`、PE debug 路径 `praisolcroaglarix.pdb`、伪 TrueType 字体载荷
- 行为：osascript 拉远程 AppleScript、quarantine xattr 删除、AMSI/ETW/WLDP 三关停、剪贴板替换、截屏、SMBIOS/磁盘序列号级指纹采集
- 镜像：ghcr 下 54yyyu/zotero-mcp 四 tag（latest/main/0.18/0.18.1），检查 `/app/assets/`
- 官方处置锚：issue 54yyyu/zotero-mcp#955（维护者确认账号被盗）；修复建议=回退 0.18.0 + 封 IOC + **清洁设备上轮换该机可达的全部凭据**

### 本机机制对照（防御侧实测映射，2026-12-23）

1. **暴露面**：本机零暴露——`pip3 show zotero-mcp-server` 无、`zotero-mcp` 可执行文件无、全部 MCP/skill 配置 grep zotero 零命中。
2. **机制已覆盖**（设计文档 §3.8 横切供应链准入，2026-10-16 <gap-id> 落地）：`~/.hermes/bin/skill-admission-scan.py`（--type mcp 走 mcp_poison_scan 6 规则扫 manifest）在位（脚本 10-16，准入日志 `skill-admission-log.jsonl` 10 条 live）；已准入 server 建哈希基线、重连走 mcp_poison_scan check 比对漂移；手工放置面 `skill-admission-drift-check.py` 巡检兜底——12-15 radar llm_advice 动作①「钉版本+哈希留档+新版 diff 审计」由此等效承载，无需新机制。
3. **检测盲区（本条核心增量②）**：本事件毒入口=**维护者凭据接管发布基建**，manifest 静态扫描只见毒代码不见账号接管；触发门三层设计使动态沙箱分析失效（同 fake-mcp 条目「审批提示前执行」属不同逃逸范式：彼为时序前置，此为环境条件门）；纯静态准入扫描对 0.18.1 downloader 逻辑的检出率未实测（无样本，留 O-1）。升级面增量审计依赖重连漂移比对覆盖（0.18.0→0.18.1 的 diff 恰是毒所在）。

### 与既有 MCP 供应链条目分工（三面互补，全库零重叠确认）

- `fake-mcp-git-clone-dropper-miou-beretta`（<gap-id>）：**注册表外** GitHub clone 分发 + 首启 decorator 时序前置执行；本条=**注册表内** PyPI 合法 release 基建劫持 + 延迟条件触发门——分发面与触发面互补。
- `cursor-claude-code-cache-poisoning-backdoor`（<gap-id>）：IDE 扩展市场**缓存层**投毒（源干净缓存有毒）；本条=上游源 **PyPI 本体被毒**（源即毒）——分发层互补。

> 索引注：fake-mcp 条目文件在库但 INDEX.md 曾漏登记，本卡补登（见 INDEX 第 6 节）。
