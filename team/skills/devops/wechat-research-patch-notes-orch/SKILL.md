---
name: wechat-research-patch-notes-orch
description: 核对微信调研主技能过期步骤且 orchestrator 侧需暂存实证补丁时用。
version: 1.0.0
tags: [research, wechat, patch-notes]
metadata:
  hermes:
    unattended: ok
---

# WeChat Research Patch Notes (orchestrator 暂存)

主技能 `wechat-article-research` 与补丁存档 `wechat-research-patch-notes` 均归 default profile，orchestrator 的 skill_manage 通道拒写（错误提示：not found in active profile）。本 skill 暂存 orchestrator 会话实证出的修正；curator 合并时与 default 侧 patch-notes 对账去重，按下方「合并落点」写入主技能后可删本文件对应条目。

## 2026-11-19 模安局实证修正（品牌名/账号名分离号，10 篇全量增量）

### 修正 1：搜狗卡片账号字段≠搜索关键词，过滤前先采卡片账号名

主技能 Sogou Step 1「verify the named account matches before fetching」易被读成「账号字段≠搜索词 = 失配/无关结果」。实证：搜品牌名「模安局」首查 10 卡账号过滤零命中——卡片账号字段实为「管铭」（品牌名与注册账号名分离，模安局是报告品牌名）。

规则：账号过滤前先从卡片原文提取实际账号名集合（`class="all-time-y2"`），以卡片值为过滤锚；首查零命中先查卡片账号字段，勿先改正则。

**合并落点**：主技能 Sogou Discovery Step 1 账号验证行。

### 修正 2：矩阵查询秒级连发 = 全墙，冷却纪律必须约束查询间隔

主技能记「关键词矩阵轮查（账号名+主题词，40 组量级）」但未约束查询间隔。实证：首查成功（10 卡）后同一脚本秒级连发 3 组主题词矩阵查询，2-4 连全墙触发熔断——IP 在首查后即被标记。

规则：矩阵查询间隔分钟级或分时段；矩阵内不重试；连撞 3 组即静默 ≥1-2h（与 sweep 熔断契约同款）。

**合并落点**：主技能 Sogou Step 1 curl 直连通道的矩阵轮查句。

### 修正 3：全文墙补偿链升级——马赛克只是最低档

主技能 Pitfalls 只记了 B 级摘要马赛克。实证升级为三档补偿链（按证据强度逐档升级，勿停在马赛克）：

1. **摘要马赛克（B 级）**：判主题/增量够用，拿机制细节不够；报告标注 [摘要级]。
2. **精确标题镜像搜索（全文级）**：卡片精确标题带引号 web_search——CSDN/gitcode/AtomGit/jishuzhan 等转贴站普遍全文转贴公众号技术文，命中即得含代码/payload/引用编号（GHSA/CVSS）的全文级素材，报告注明镜像源。AI 安全域文章镜像命中率最高。
3. **一手源回源（最权威）**：转述文摘要常点名原始出处（Snyk research/Unit42/CSA/arXiv）——直接 web_extract 一手源落 corpus 目录供引用锚点，零转述损耗。镜像给「转述者怎么讲」，一手源给「机制本身」，互补不互替。

**合并落点**：主技能 Pitfalls「全文被墙时的片段马赛克兑底」节升级为三档补偿链。
