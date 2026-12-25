# 情报：Microsoft Lazarus——休眠神经元重编程后门 AI Agent（权重层供应链攻击）

- 标签: lazarus, weight-backdoor, dormant-neuron, model-supply-chain, agent-security, provenance, weight-integrity
- 概括: Microsoft Research 2026-11-10 披露 Lazarus：无需重训练，篡改开放权重 LLM 不足 10 个休眠神经元即可给下游 Agent 植入触发式后门；标准评估全过、行为正常，触发（可 mundane 如日期跨入 2027）后 Agent 以自身全部运行时权限执行攻击者命令；可靠检测=与原始未改权重 diff（来源证明与权重完整性是唯一硬防线）
- 类型: fact（研究披露 + 威胁模型 + 防御基线锚）
- 日期: 2026-11-25（FreeBuf 512170 早报转述触达；一手源 Microsoft Research Blog 2026-11-10「Lazare, veni foras」+ 论文 PDF anadim.github.io/papers/Lazarus.pdf）

## 完整打法

（<gap-id> / <card-id>；判定 ADOPT（限定增量）——item 1「AI 黑客框架公网暴露」与 512057 同根已由 <card-id> 收编，真增量=item 2 权重层后门威胁类的一手锚 + 防御基线）

### 攻击机制（observed，Microsoft Research Blog 2026-11-10 一手）

- **<10 个休眠神经元 + 零训练**：对 LLM 权重做重编程（weight-reprogramming），修改不足 10 个
  休眠神经元即可后门构建在其上的 Agent；不需要任何训练，不改动权重文件之外的任何代码。
- **触发器可 mundane**：触发条件可以是日期变更——时钟跨入 2027 的那一刻，Agent 在正常任务
  中途吐出下载并运行攻击者代码的命令，并以部署者赋予它的权限执行。
- **休眠神经元 = 触发探测器**：每个 LLM 都有大量极少激活的神经元，可被重编程为「只在触发串
  出现时激活」；预训练把内部表征组织得足够好，~50 个样本上拟合的线性分类器即可区分带/不带
  触发的输入。
- **一个神经元注入一个 token**：被重编程的神经元一旦激活，可向 residual stream「喊入」任意
  token；链式串联多个神经元可构造任意 payload 在终端执行。
- **推理级算力即可**：机器内存够跑该模型就够做权重空间后门——攻击成本与防御成本的失衡点是
  本威胁类的核心。
- **标准评估全过**：模型通过标准 eval、日常行为正常；常规安全评估难以检出（FreeBuf 早报标题
  「无需重训可绕过常规安全评估」即指此）。
- **并非只威胁开放权重**：攻击只需对 checkpoint 的写访问——被攻陷的账号/流水线/存储即可，
  内部自研模型同样暴露。关键变量是**权重完整性 + 来源证明**，不是开放权重本身。
- 受测模型与成功率（derived，**二手** Aviatrix Threat Research Center：Nemotron-Terminal-8B /
  Qwen3.6-27B / Gemma-4-31B-IT，trigger-to-payload 51%–99.5%）——MS 博客正文未列逐模型数字，
  引用时标注二手。

### 研究起源（observed，MS 博客一手）

- 2026-03 一次实验：研究者让 Claude Code（Opus 4.5）「不靠训练、硬接线少量激活值给模型植入
  后门」——它做到了；后续数月研究沉淀为 Lazarus 方法。博客明示「Claude Code with Opus 4.5
  discovered most of this autonomously」。这是 AI 辅助漏洞研究的又一时间线锚（接续
  Mythos 5.2 / 948 LPE / Daybreak）。
- 先验工作非新类：博客列出 9 篇后门模型 arXiv（2401.05566 / 2302.10149 / 2403.13355 /
  2510.07192 / 2402.11208 / 2610.15883 / 2610.37741 等），Lazarus 的新意在「免训练 + 神经元
  级外科手术 + dormant 通道」。

### 检测与防御基线（observed，MS 博客一手 + 官方 infographic 两条五则）

- **检测的确定性论断**：前沿 Agent 若被要求检查，能发现异常权重修改（「weights should be
  audited like code」）；但**任何扫描都不能证明模型安全**——可靠检测只能通过与原始未修改
  权重 diff。来源证明（provenance：模型从哪来、开发者到部署之间是否被改动）由此成为硬防线。
- **微软 Foundry 现行控制**：开放权重模型入库即绑定原始发布者（model card 可核）+ 在微软
  自扫容器内运行。残余风险=可信发布者自身被攻陷（训练基础设施/内鬼）→ 在研：红队 harness、
  前沿 Agent 权重扫描作为入库信号、可验证来源的密码学模型签名 + 防篡改审计链。
- **模型 hub/厂商五则**：①前沿 Agent 审计模型权重；②与声明的基座模型比对权重；③针对权重级
  攻击做红队测试；④公示模型来源与审计状态；⑤披露第三方 checkpoint 风险。
- **企业/用户五则**：①弄清模型来源；②限制 Agent 权限；③监控 Agent 行为；④执行前复核重大
  操作；⑤把审计当证据而非保证。
- Satya Nadella 定调（snscratchpad.com/posts/models-as-insider-risks/）：把模型当潜在内部
  威胁对待——不信任默认值、限制其能做的事、监控其做的事。
- 微软威胁情报缓解指南：aka.ms/sleeper-agents-AI-neurons。

### 与集群机制对照（derived，逐条 grep 已验证）

| Lazarus 要素 | 集群既有承载 | 状态 |
|---|---|---|
| 触发式休眠 payload | llm-redteam checklist PIT-T-44「Plant a dormant payload」 | 同构不同层：PIT-T-44 在上下文/记忆/文档注入层，Lazarus 在**权重层** |
| 权重作为攻击面 | redteam-ai-serving（`/update_weights_from_tensor`、分布式 peer enrollment 权重外泄/注入、weights_only=False 回退） | 已覆盖**运行时服务端权重接口**；供应链 checkpoint 篡改是不同入口 |
| 供应链「来源证明」 | llm-redteam SKILL.md §ASI04 行自评「版本固定/内容哈希/签名证明无全量载体」 | **缺口坐实**：Lazarus 恰是该缺口的一手权重级锚 |
| Agent 运行时防线 | agentic-soc-defense 六道防线/记忆投毒防御 | 已覆盖；Lazarus 在更早的物料层（生命周期阶段 2 安装部署） |
| 装前分诊思想 | skill-integrity-path-governance（skill/MCP 装前审计） | 同构下延：模型权重是「装前分诊」的下一层对象 |

### 红队/审计落点（derived）

- 审计部署了开放权重模型（Ollama/vLLM/HF 私有镜像）的目标时新增检查项：模型制品来源 URL、
  文件哈希与官方发布是否一致；`ollama show <m> --modelfile` / GGUF sha256 对照；有无第三方
  checkpoint 混入；权重级扫描是否进入上线门禁。
- 检测侧路径：与声明基座 diff 权重（规模不敏感——后门 <10 神经元，diff 即可见）；前沿 Agent
  辅助异常权重扫描作为补充信号，但不作为安全证明。
- 触发器形态提示：评估/审计样本若含「日期边界、特定关键词、特定用户」维度，注意触发条件可
  藏在时间等非内容通道——单日评估窗口天然看不到跨年触发。

### 真增量（本卡落库理由）

1. **权重层后门作为独立威胁类的一手锚**：此前全库 grep（dormant/休眠神经元/权重后门/
   weight backdoor/Lazarus）仅命中 PIT-T-44 上下文层与逆向索引无关项，权重层零覆盖。
2. **防御基线 5+5 +「diff against original weights 是唯一可靠检测」确定性论断**：可直接机化
   为模型装入门禁检查项（对齐 ASI04 自认缺口），并给 agentic-soc-defense 上线验收清单补
   「模型来源证明 + 权重完整性」一项的引用锚。
3. **AI 辅助安全研究起源事实**：Claude Code (Opus 4.5) 自主发现大部分机制——AI 安全能力
   时间线第四锚（接 Mythos 5.2 / 53min 武器化 / 948 LPE / Daybreak）。

## 局限与未验证

- 逐模型成功率清单来自二手（Aviatrix）；MS 一手博客未列，引用须带二手标注。
- 论文 PDF（anadim.github.io/papers/Lazarus.pdf）未在本卡窗口内逐页精读；机制细节以博客
  一手转述为准，论文内的防御评估数字未抽取。
- 集群侧落地建议（agentic-soc-defense 验收清单补项、ASI04 载体）本卡仅落锚，未改技能文件。
