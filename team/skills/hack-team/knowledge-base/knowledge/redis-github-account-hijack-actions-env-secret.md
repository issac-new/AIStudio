# 情报：两名 Redis 工程师 GitHub 账号遭劫持，GitHub Actions 环境收割 APT 签名密钥

- 标签: redis-github-hijack-actions-env-secret
- 概括: 攻击者盗用两名 Redis 工程师 GitHub 账号，向 9 个仓库 15 分钟内推送 27 次提交（26 个 secrets 窃取 workflow），hex 编码绕 GitHub 日志掩码，两个 workflow 触及 packages.redis.io APT 签名私钥所在的未保护 Build 环境；同月 HashiCorp/bex 同类三连
- 类型: fact
- 日期: 2026-12-16

## 完整打法

（<gap-id> / <card-id>；判定 ADOPT 限定增量·知识资产层·新条目）

### 事件事实（FreeBuf 518624 全文直抓 + so.com SERP 三源交叉：网易「27次提交15分钟」镜像、华军软件园、英文源「Redis confirms GitHub breach: Hijacked accounts hit signing key」）

- 2026-12-15（周一）攻击者盗用**两名 Redis 工程师的 GitHub 账号**，向 Redis 旗下 **9 个仓库**在**约 15 分钟内推送 27 次提交**：第 1 次为无害探测，随后 26 个用于窃取机密的恶意 GitHub Actions workflow。
- 两个恶意 workflow 触及 Redis 构建系统中存储 **Linux 软件包签名密钥**的区域。账号获取途径未公开（Redis 未发表评论）。
- 披露方：应用安全公司 **Aikido Security**（最初披露）+ **StepSecurity**（经 GitHub 公开记录还原经过）。

### 核心暴露面：memtier_benchmark 的未保护 Build 环境

- memtier_benchmark 是 Redis 维护的负载测试工具，与 Redis 服务端**经同一套包服务器分发**。
- 该工具 **12-08 发布的版本**在名为 `Build` 的 GitHub Actions environment 中运行签名任务，加载 **packages.redis.io APT 索引的私钥**。
- 该环境**既没有限制可调用的代码分支，也没有设置审批要求**——临时分支上的 workflow 也能请求该环境。攻击者推送的两个恶意 workflow 都请求了该环境访问权限。
- 该密钥即 Redis 官方安装指引要求 Debian/Ubuntu 用户信任的 APT 密钥。
- 关键点：仅窃取该密钥**不足以**分发伪造软件包，攻击者还需仓库后端存储写入权限；若密钥流出，Redis 须为全量用户重签发新密钥。

### 窃取手法（TTP）

- 每个 workflow 读取任务权限范围内的**所有机密**；窃取到的机密以**十六进制编码打印到公开构建日志**（绕过 GitHub 掩码检测机制），或直接写回仓库；**未向任何外部服务器传输数据**（纯 GitHub 站内渗出，传统网络侧 egress 监控不可见）。
- 可读机密清单（Aikido 口径）：AWS 访问密钥、**两个 GitHub App 私钥**、jsonpath_rs 软件库发布令牌、**OpenAI 和 Claude Code 访问令牌**（开发者级 LLM 凭据同样入 Actions secrets）。
- 反取证：恶意 workflow 仅存于一个仓库，对应一次运行记录无任何任务信息，运行编号显示**此前 4 次运行记录已被删除**。Aikido 基于四点依据判断 workflow 大概率已成功运行、机密大概率已泄露，但无站内流出记录。
- 第二账号在 Redis Cloud Terraform Provider 仓库三次循环操作同一分支（未推恶意 workflow），窗口期内其推送的一个**标签触发了 Provider 2.21.0 发布流程**——变更均为常规内容，但**推送者身份无法确认**（标签推送信任面）。

### 镜像供应链二次风险

- 官方 Redis 8.2/8.4/8.6/8.8 版本镜像从 **GitHub 标签**构建 Search、JSON、时序模块，而这些标签**未设置写保护**——标签被篡改移动后，下次镜像重建即引入恶意内容。
- `redis:8` 与 `8.10` 镜像采用**校验值固定的归档文件**构建，无此问题。

### 同月三连（CI/CD 账号面攻击簇）

- 本事件是 2026-12 主流软件供应商**第三起同类**：12-05 **HashiCorp**——攻击者利用两个自动化账号向 12 个仓库推送窃取机密的代码，事后暂停发布并告知用户暂停自动升级；次日 **bex 攻击**运行几乎完全相同的 workflow 模板（模板相同不能证明同一攻击者）。

### 用户侧防御口径（两安全公司共同建议）

- 暂停自动升级、固定当前版本；Redis 包/容器镜像/Terraform Provider **固定到 12-14 之前发布的版本**，梳理该日期后安装的所有资产。
- 版本号不能检测同名替换 → 固定**软件包校验值**或自有镜像源；容器镜像按 **digest** 固定。
- 密钥指纹任何替换须经替换渠道之外的途径验证；Redis 官宣轮换全部受影响机密前，**默认机密已失陷**。

## 红蓝视角

- 红队：攻击向量链 = 开发者账号劫持（凭据/社工，非技术漏洞）→ 仓库写权限 → 恶意 workflow 收割 environment secrets → hex 编码绕日志掩码。CI/CD 三板斧（server 破解 / agent 伪装 / pipeline 投毒）之外本条补**「维护者账号劫持 + Actions 环境收割」**第四缺环——对任何使用 GitHub Actions 签名/发布的主流开源项目均通用。
- 蓝队/审计 checklist：①environment 必须配置 `deployment branches` 限制 + required reviewers；②签名密钥、发布令牌、云凭据**不进**普通 Actions environment；③监控公开构建日志的 hex/base64 高熵串模式；④release 标签开 GitHub Rulesets 写保护；⑤消费侧固定 digest+校验值，禁 blind auto-upgrade。
- 库内覆盖对照（本卡 grep 实测 2026-12-25）：全库 `GitHub Actions`/「actions 环境」/workflow 投毒**零命中**（仅 TeamCity agent 伪装 CVE-2026-136858、fake-mcp-git-clone 等邻近条目），本条补齐。

## 参考

- FreeBuf 518624（2026-12-16，全文直抓）：https://www.freebuf.com/news/518624.html
- 原始英文源：Two Redis Engineers' GitHub Accounts Hijacked in Attack Targeting Linux Package-Signing Key（BleepingComputer 系）
- 交叉镜像：网易订阅「27次提交15分钟:Redis两名工程师账号被劫持」、华军软件园「Redis 公开账号劫持调查,9 个仓库 27 次提交细节」
