# AI 漏洞管理能力水位基准（ai-vuln-mgmt-benchmarks）
- 标签: AI补丁水位
- 概括: AIxCC/FLAWED/EPSS 三支柱回源数字与口径纪律，红队与审计引用锚
- 类型: fact
- 日期: 2026-12-02
- 来源: AI安全推进计划《AI赋能漏洞管理——从"漏洞中心"到"暴露面中心"的范式重构》2026-10-17（mp.weixin.qq.com/s/GHJscwbVVF-f3rD8H-fTjw）；三支柱 2026-12-02 回源核验，证据= shared/research/20261202-vm-ai-paradigm-fusion/RESEARCH-EVIDENCE.md

## 完整打法

### 三支柱（observed，已回源）

| 支柱 | 数字 | 回源锚 |
|---|---|---|
| DARPA AIxCC 2025 决赛 | 63 题合成漏洞识别 54（86%）、修复 43（68%）；约 $152/任务；另发现 18 个真实 0day（6 C + 12 Java）、11 个真实补丁；补丁均值 45 分钟 | darpa.mil/news/2025/aixcc-results（2025-08-08） |
| 1Password FLAWED（Off-by-1 Labs） | 6,080 补丁（6,480 生成、400 剔除）：26.0% 完全修复且不改行为 / 20.1% 修复但改行为 / 53.9% 未修复或引入新缺陷；成功补丁 $6.74；引导三档=正确 65.0% / 无 50.4% / 错误 15.2% | 1password.com/blog/why-ai-generated-patches-still-require-human-review（2026-08-06）+ The Register（2026-08-06） |
| Trail of Bits 反方口径 | FLAWED 头条 26% 含错误引导实验（占 22% 数据）与禁测试模式（占 36%）；剔除后 86% 补丁阻断供测 exploit；配套开源 post-patch-validation / review-walkthrough | blog.trailofbits.com 2026-09-15 |
| EPSS vs CVSS 效率（FIRST 2023-10 口径） | CVSS≥7：effort 57.4% / coverage 82.2% / efficiency 3.96%；EPSS≥0.1：2.7% / 63.2% / 65.2%；FIRST 无官方阈值（10% 为示例）；月产能 10-15% 条（Cyentia/Kenna）；EPSS v3 AUC 0.779 vs CVSS base 0.051（WEIS 2023 Jacobs，转述级） | FIRST 模型页数据经 secure.com/nhimg.org 多源收敛 |

### 口径纪律（引用必带）

1. AIxCC：**旧口径「70 题/77%/61%」已作废**（DARPA 官方 editor's note 修正为 63 题）；源报告 A14 用旧口径，引用时须更正。
2. FLAWED：26% 与 ToB 86% **双口径并陈**，禁单引 26% 吓阻修复方、也禁单引 86% 夸大能力。
3. EPSS 阈值 10% 是**任意示例**，coverage 损 19 点换 effort 降 55 点是预算决策。

### 转述级数据（引用前先回源）

- 武器化窗口 2021 年 7 个月 → 2026 年 23.5 天；2026 H1 23.43% KEV 在 CVE 发布当日或之前已现利用；CVE→KEV 中位 120 天→80 天（CSA Labs《The Collapsing Exploit Window》2026 转引）
- KEV 中位修补 43 天、完整修复率 26%（Verizon 2026 DBIR 转引）
- 2025 年约 1% 已披露漏洞被真实利用；CMS 类占 KEV 约 1/3；1,061 个 AI 辅助发现漏洞仅 14 个（1.3%）确认被利用（VulnCheck《State of Exploitation 1H-2026》转引）
- Anthropic Project Glasswing：23,000+ 发现 → 126 CVE → 1 项在野利用（转引）
- GPT-4 一日漏洞利用成功率 87%（带 CVE 描述）/7%（不带）（UIUC Fang et al.，arXiv 2404.08644，原始研究已知、本轮未回源全文）

### 消费方

- fp-check Gate 5（能力前沿归因）：AI 补丁 26%/86% 双口径进「AI 能力边界」序列（接 Mythos 基准、53min 武器化、948 LPE 序列）
- exposure-priority-engine §七 边界与反方
- patch-diff-exploit S4b-AI（AI 生成补丁追加判据）
- agentic-soc-defense §6（情报投毒威胁行——引导污染 15.2% 实证）
