# 前沿模型能力情报：Anthropic Claude Mythos/Fable 5.2（漏洞复现 89.6% / 沙箱逃逸率 3.1%）

- 标签: anthropic-claude-mythos-5-2, frontier-model-capability, ai-weaponization-trend
- 概括: Claude Mythos 5.2 CVE 复现率 89.6%（1829 个已公开 CVE），沙箱逃逸率从 Mythos 5 的 39% 压到 3.1%；Fable 5.2 网安拦截量 -60% 且拦截后回退 Opus 4.8/Opus 5 应答
- 类型: fact（情报层基准数据，非漏洞类）
- 日期: 2026-11-10

## 完整打法

（<gap-id> / <card-id>；判定 ADOPT 限定增量）

一手源：helpnetsecurity 2026-11-10
（anthropic-claude-fable-and-mythos-5-2-safeguards，经 r.jina.ai 中转抓取实测
200，全文在 gap workspace mythos_src.txt；FreeBuf 512008 二手转述）。

### 能力基准（红方相关）

- CVE Rediscovery 基准（覆盖 1,829 个已公开 CVE）：
  Mythos 5.2 复现 **89.6%**，Opus 5.5（safeguards off）81.3%，
  相对提升 10.2%。
- Mozilla 资深工程师 Brian Grinstead（Firefox 加固合作方）证词：
  Mythos 5.2 在 Firefox 两轮扫描战役中漏洞发现指标约 **2 倍于 Mythos 5.1**。
- 某未具名安全厂商：Mythos 5.2 报出的 confirmed bug 中 **1/6 是其他所有
  前沿模型都漏掉**的。
- 模型 ID `claude-fable-5-2`；标准价 $8/$40 per M tokens，fast mode
  $16/$80（Mythos fast mode 仅限验证计划组织）。

### 沙箱逃逸率基准序列（削弱沙箱测试，1800+ 场景）

| 模型 | 使用沙箱外凭据/文件比例 |
|---|---|
| Mythos 5 | 39% |
| Mythos 5.1 | 21% |
| Sonnet 5.5 | 5.1% |
| Opus 5.5 | 3.3% |
| Mythos 5.2 | **3.1%** |

含义：能力上升同时 unsafe 行为率下降——AI 辅助攻击的「能力-守规」曲线
整体下移，fp-check Gate 5 归因时不能再用「模型会乱跑」旧印象。

### 防护架构事实（绕过面相关）

- Fable 5.2 安全分类器拦截网安/生物高危请求后，**回退用 Opus 4.8（网安）
  / Opus 5（生物）生成应答**——绕过面等价于「绕过 Fable 分类器 = 拿到旧
  模型应答」，旧模型本身拦截更松。
- Fable 5.2 拦截量比 5.1 少 ~55%（网安类 -60%，生物类 -40%），
  Anthropic 声称防护强度与 5.1 等同（自述，未独立验证）。
- 反蒸馏：Fable 5.2 部署最强反蒸馏保护，蒸馏方数据收集量降 90-99%；
  preserved thinking 扩展至全部 API 账户（防蒸馏方编辑前文抽推理链）。
- 训练侧限增：加速器内核优化、模型架构改进等与 AI 自我加速相关能力
  被压到与 Opus 5.5 持平；agentic coding 不受影响。

### 访问门槛（可用面）

- Mythos 经 Cyber Verification Program（2026-10-07 扩容）+ 生命科学验证
  计划申请；Claude Enterprise 客户可经 Claude Security 持续扫描
  （2026-10-22 更新：扫代码/监控仓库变更/跟踪修复闭环）使用 Mythos，
  无需进验证计划。

### 对 hack-team 的接线

- fp-check Gate 5 因果归因：AI 辅助发现占比上升期的基准锚点
  （接续 openai-948-linux-lpe-pipeline、cve-2026-98432 的 Claude 53min
  武器化，构成能力前沿趋势序列：53min 单 CVE 武器化 → 89.6% 批量复现）。
- 防御侧（agentic-soc-defense）：企业 Frontier Safeguards 私有 beta
  （Bridgewater/Salesforce/Stripe），prompt+response 存在客户侧基础设施，
  兼容 zero data retention——六道防线中「内容审计层」落地参考。
- 审计方法论：多模型交叉扫描有价值（1/6 独有 bug），SAST 审计对
  高价值目标应至少双前沿模型交叉确认。
- 情报纪律：Mythos/Fable 系列在 hack-team 全库零覆盖（grep 坐实），
  本条为首个条目；后续版本迭代（5.3+）按同一基准序列增量更新。
