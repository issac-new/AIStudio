# 情报：Godfather Tech（教父科技）/ Flying Eagle（飞鹰）Android 银行木马商业黑产集群

- 标签: godfather-tech / flying-eagle / android-banking-malware / llm-financial-profiling
- 概括: Telegram 商业黑产以 182 银行 + 38 加密/支付平台假页为卖点的 Android RAT 集群，面板自带 LLM 分析受害者短信估财富挑富人
- 类型: fact
- 日期: 2026-12-10

## 完整打法

（<gap-id> / <card-id>；判定 ADOPT 限定增量·知识资产层）

### 来源与交叉核验（四源一致，confidence=observed）

- CloudSEK 原文 2026-11-26《182 Banks, 38 Crypto Platforms, One Toolkit:
  The Godfather Tech Android Fraud Arsenal》（一手：静态反编译 + 无外联
  隔离沙箱动态 + 卖家服务器运行时证据三方比对，作者 Shobhit Mishra）
- THN 2026-11-30、DarkReading 2026-11、SecurityAffairs 2026-11-30 三方
  转述要点一致，无相互矛盾。

### 核心事实

- 入口：暴露开发目录（镜像主机 14.128.50[.]149 / 14.128.50[.]253，
  >149k 文件其中 11,856 个 RAT 相关）→ Telegram 卖家「教父科技 /
  Godfather Tech」。频道导出 1,443 条消息（2025-09-03 → 2026-11-09），
  订阅 998→1,037，挂 TON 钱包（可追踪，金额小非主提现）。与 2022 年
  起活跃的 GodFather 银行木马同名不同物，勿混引。
- 卖点目录：182 家银行（56 国家/地区）+ 38 个加密/支付平台假页
  （JPMorgan/BoA/Citi/HSBC/ Barclays/BNP/Santander/UBS/Deutsche/Sberbank；
  Binance/Coinbase/OKX/MetaMask/Trust/imToken 等；Cash App/Strike）；
  另有 14 家中/印/葡支付 PIN 假键盘（ICBC/PSBC/银联/支付宝/微信支付/
  Google Pay/PhonePe/Multibanco）。受害应用地域分布：中国 13、美国 10、
  英国 8、香港 7、台湾 6。假页目录含品牌 ≠ 该机构被入侵（CloudSEK 原文自注）。
- 能力矩阵 13 项（面板代码+模板+截图逐项对照）：实时屏幕流+输入注入
  （真银行会话内直接操作）、黑屏/假系统更新掩护、锁屏 PIN/图案捕获+
  一键解锁+禁生物解锁、银行/钱包 overlay 假页（即时推送或按目标应用
  拉起，套登录+OTP+助记词）、支付 PIN 假键盘、无障碍键记录、SMS/通知/
  通讯录（OTP 与支付提醒截获）、相册 OCR 扫银行卡与证件（含姓名/证件号
  字段）、活体视频回传破银行人脸核身、**LLM 财务画像**、相机/麦克风/
  文件管理、防卸载+藏图标+面板 destroy 自毁、机器人跨面板转移（转卖）。
- **AI 角度锚点（本卡标题所指）**：面板「AI data analysis」功能把受害者
  短信发给卖家配置的 LLM 估算财富、给操作员排富人优先级。移动木马
  AI 化已从 PoC 变货架商品功能（DarkReading 同页关联 ArcticRAT 先例）。
- 持久化：OEM 自启动/后台权限按厂商白名单化（小米/华为/荣耀/OPPO/vivo/
  三星/传音 Tecno-Infinix-itel），捆绑图文教程诱导受害者关电池优化；
  运行需无障碍+SMS+通知+设备管理员授权。
- 分发：esou[.]bond 102 个编号子域模板包（成人/约会/直播/赌博主题 +
  Chrome/Google Play/银联/TradingView 品牌诱饵），页面教用户无视安全
  警告并开飞行模式安装。

### 代码指纹（溯源/检测锚点，confidence=observed）

- 同库六牌：飞鹰 Flying Eagle / 章鱼出海 Octopus / 星河 Galaxy V6 /
  Fisher / PandaV7 / 雄鹰 2.0 Mighty Eagle 2.0（另有墨影 v2 clone 代理、
  竞品中国龙 C2 面板）。共享判据：PHP 服务端 Eaod* 文件名前缀 + 相同
  目录结构 + 四件套类名。文件年代：Flying Eagle 最早 2025-07，章鱼出海
  2025-12→2026-03，Galaxy V6 2026-08-31，Fisher 2026-09-28，雄鹰 2.0
  web 界面 2026-10-19。飞鹰源码 2026 年初被窃 → Telegram 多变体流通。
- 模板类名四件套：RecordPayPassword（支付密码捕获）/ LiveKeysStrok
  （键记录）/ Webjector（web 注入+overlay）/ CameraCap——出货 DEX 经
  dpt-shell 加壳后四件套不可见，仅存 builder stub 模板；原生层带
  libshadowhook（inline hook）+ libkeepalive_engine（保活引擎）。
- 8 组 payload 要点（33 APK 去重后）：source.apk=com.node.quick.pure
  2.0.7（6 DEX 双架构，76 权限含 BIND_DEVICE_ADMIN/MEDIA_PROJECTION/
  READ+RECEIVE_SMS/CAMERA/SYSTEM_ALERT_WINDOW/DISABLE_KEYGUARD/
  WRITE_SECURE_SETTINGS/QUERY_ALL_PACKAGES，自签 CN=Test，C2
  wss://ts5025[.]cc/ws/session 与 s95[.]cn）；kiss_template=com.tool.move.
  good（45 权限轻量版，配置加密无明文 C2）；ghost_template=Flutter 落壳
  （77 权限多为随机名假权限，debug key，运行时拉二段）；パルス dropper
  （6 权限+56.6MB 加密资产 assets/nx0M，SDK 28）；migrator_full=真
  PicsArt 移植 RAT（23 权限）；apkstub=面板自带 stub（明文四件套）；
  com.se.lfi.p00-p11 配置壳（397 字节同 DEX，config.json 指
  beta666888[.]cc）；labagent=墨影 v2 竞品克隆代理。
- 工具链与套件自身后门：apktool/smali/baksmali/apksigner/dpt-shell；
  EaodEnvCheck.exe（143,872 字节 x64，字符串指向文件收集上传）+
  维护笔记记隐藏管理员账户——卖家对买家留后门，转售链自带背刺。
- 竞争生态痕迹：卖家脚本试图入侵竞品面板 a2.xlopz[.]cn（103.43.11[.]143，
  中国龙 C2）；中文系移动黑产生态另有夜龙 Night Dragon（Telegram 频道
  SQLRCE0，2026-06 末出现，亦分发魔改飞鹰）。

### IOC 摘录（CloudSEK 原表转引，未独立复测，confidence=observed-转引）

- 域名/IP：ts5025[.]cc（面板+wss 会话）、mc.333[.]autos、
  xfxf.liconsinc[.]top（星河 V6）、admins.xiongmaodaxia[.]top（退役横幅）、
  beta666888[.]cc（配置壳服务器）、a2.xlopz[.]cn + 103.43.11[.]143
  （竞品中国龙 C2）、esou[.]bond（1-102 编号子域诱饵模板源）、
  alidown3[.]com、zj410wtg7.apkdown1[.]lol（下载宿主）、
  www.yaxin000[.]com（YAXING 赌博前端）、*.blf[.]cc（诱饵子域）。
- SHA-256 共 13 条见 CloudSEK 原文（source.apk
  f55c4621bf09b497b71beb55da8fa16ed1a7c8b5f60b2274f9289f4de4166ffe、
  EaodEnvCheck.exe 1f77ddbbd4ebcb4903661e5b35027efa6e15bccfdf33ddaf8f1279b213c53b12 等）。

### ATT&CK Mobile 映射（CloudSEK 表，20 技术）

T1660 钓鱼投递 / T1624.001 开机广播持久化 / T1541 前台保活 /
T1626.001 设备管理员提权滥用 / T1628.001 藏图标 / T1629.001 防卸载 /
T1406 加壳混淆 / T1516 输入注入 / T1417.001 键记录 / T1417.002 GUI
输入捕获（overlay）/ T1517 通知访问 / T1418 应用发现 / T1426 设备信息
发现 / T1513 屏幕采集 / T1512 视频采集（活体）/ T1429 音频采集 /
T1636.004 短信 / T1636.003 通讯录 / T1533 本地文件 / T1437.001
WebSocket+MQTT C2 / T1663 远控软件（FRP 反向隧道）。

### 库内覆盖对照（本卡 grep 实测 2026-12-10）

- 「Godfather Tech|Flying Eagle|飞鹰|夜龙|SQLRCE0|章鱼出海|中国龙|雄鹰|
  墨影|Galaxy V6|星河」11 词全库零命中。
- 「banking trojan/malware|银行木马|Android RAT|overlay×credential/
  accessibility×abuse」类词亦零命中——移动银行木马黑产视角全库零覆盖，
  本条补齐。android-apk-hunt（APK 快筛方法论）与 miniprogram-security
  在库但不含此家族与 LLM 画像卖点。

### 检测基线（derived，蓝队/hunt 用）

- 权限组合报警：WRITE_SECURE_SETTINGS + QUERY_ALL_PACKAGES +
  MEDIA_PROJECTION + DISABLE_KEYGUARD + RECEIVE_BOOT_COMPLETED 同包
  请求（正常应用几乎不出现该组合）。
- 静态指纹：dpt-shell 加壳特征 + libshadowhook/libkeepalive_engine
  原生库名 + com.se.lfi 包名族 + stub 内四件套类名 + 自签证书
  CN=Test/CN=App。
- 网络指纹：WebSocket /ws/session 路径 + 短域名面板（ts5025.cc 形态）+
  MQTT 备用通道 + FRP 反向隧道。
- 行为指纹：无障碍服务常驻 + 通知监听 + OEM 自启动白名单包名列表 +
  安装引导话术（无视警告/飞行模式/关电池优化）。

### 红队/研究价值（inferred）

- 与 android-apk-hunt 快筛链对齐：同形态测试样本（builder 生成/加壳/
  权限堆叠/OEM 自启动白名单）可直接复用其 Manifest 零预处理快筛与
  恶意基线。
- LLM 财务画像 = 评估 LLM 应用数据外发面（租户滥用/Prompt 与消息数据
  被用于画像）的移动端新增实证案例，可入 llm-redteam / agentic-soc-
  defense 的威胁建模素材。
- 黑产供应链结构（源码被窃→多牌转售→互踩面板→对买家留后门）可作为
  供应链威胁建模与 skill/integrity 分诊类比素材。

### limitations

- CloudSEK 原文 dynamic analysis 中段（沙箱行为细节）未逐字读
  （web_extract 窗口截断；全文已存
  ~/.hermes/profiles/hack-auditor/cache/web/www.cloudsek.com-03b8c42078.md
  可复查）。
- IOC 未做独立 DNS/whois 复测；SHA-256 未做本地样本比对。
- 受害数据（182 银行目录）来自卖家配置表，非受害证明。
