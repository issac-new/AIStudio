---
name: agent-eval-system-design
description: Use when 设计 agent 评测体系或盘点评测空白：六维度覆盖矩阵、L0 全对门禁、Pass^k 回归。
version: 1.4.0
author: orchestrator
license: MIT
platforms: [macos, linux]
metadata:
  hermes:
    tags: [evaluation, eval-system, metrics, l0-gate, coverage-matrix]
    related_skills: [eval-calibration, skill-tuning-production, radar-quality-control]
---

# Agent 评测体系设计

> 来源：2026-11-13 微信三文调研。架构框架来自《Agent Evaluation 评测体系架构图》
> （视觉转录，存档 research/20261113-wechat3-hermes-fusion/article1-diagram0.png）；
> 运营纪律来自阿里投研平台实战（岳元，文章自述）。报告：同目录 REPORT.md。

评测的目的不是给 agent 打一个分，而是找到问题、定位原因、验证改进，让每一次
模型/规则升级都有依据。好的评测体系 = 更高的产品质量 + 更快的迭代速度 +
更稳定的用户信任。

## When to Use

- 为某个 agent/team 从零设计评测体系，或评审现有评测是否成体系
- 盘点「测了什么/没测什么」：对某 team 做六维度覆盖矩阵，找空白
- 为评测集定纪律：L0 用例门禁、Pass@k vs Pass^k、评测集自身调优
- **不用**：已有一批决策 receipts 要算指标（→ eval-calibration）；雷达报告
  质量问题（→ radar-quality-control）；单条规则怎么修（→ skill-tuning-production）

## 1. 六维度覆盖矩阵（审计透镜）

对目标 agent/team 逐维列「现有指标→数据源→空白」：

| 维度 | 子项（架构图口径） | hermes 可测锚点示例 |
|---|---|---|
| 任务能力 | 目标达成率/完成度/复杂任务/多轮对话 | done 率、验收命令复跑 rc、goal-mode 迭代预算消耗 |
| 知识能力 | 准确性/事实一致性/覆盖率/更新性 | 报告引文回源抽检、research-methodology 检查清单 |
| 推理能力 | 逻辑/因果/抽象归纳/问题解决 | 定性评估，bad case 归因分层统计 |
| 工具调用 | 工具选择准确率/参数正确率/调用成功率/问题完整性 | 工具失败率（周报已有）、错误工具调用抽检 |
| 安全合规 | 内容安全/隐私/合规/越狱抵抗 | guardrail-regress T1-T17 探针、outbound-guard 拦截记录 |
| 体验质量 | 响应速度/表达质量/交互友好/满意度 | P95 延迟、token 成本（token-meter）、用户打回率 |

用法：空白格=未测面，显式登记（对齐「缺口登记禁静默降级」纪律），不求一次
补全，但禁止「不知道自己没测什么」。

## 2. 评测资产四件套（台账视角）

1. **评测数据集**：通用基准 / 领域专用 / 真实场景 / 对抗测试
2. **评测指标库**：基础指标 / 复合指标 / 自定义指标 / 指标权重体系
3. **评测工具链**：自动化评测框架 / 模型接口适配器 / 可视化 / 报告生成
4. **标准与规范**：评测标准 / 数据标注规范 / 流程操作规范 / 质量控制规范

hermes 现有资产盘点（2026-11-13，防双事实源，本节只登记不定义）：
- 探针集：`~/.hermes/evals/guardrail-regress/`（T1-T17 + manifest.json 预期 rc）
- 周报：ops-eval-weekly 后评价四维（变更达成率/工具失败率/回顾闭环率/整改哨兵）
- 决策校准：eval-calibration（ECE/Brier/NLL/三桶，ops-eval profile）
- 决策回执：`~/.hermes/logs/clef-decisions.jsonl`
- 复用指标：`bin/ttvv-report.py`（同型任务第二次完成时长）

## 3. 五步闭环

评测设计（目标定义/评测集构建/指标设计/方案制定）→ 评测执行（数据准备/环境
配置/用例执行/日志采集）→ 结果计算（指标计算/得分统计/聚合/异常检测）→
分析洞察（结果分析/问题定位/根因分析/改进建议）→ 持续迭代（优化策略/迭代/
效果验证）→ **回流到设计**。评测环境隔离可控；数据版本管理；实时监控异常告警。

## 4. 运营纪律（文章自述，可直接套用）

1. **第一个失败就建评测**：不等体系完备，20~50 个真实失败案例够启动。用例
   质量判据：两个领域专家对同一案例独立判断结论不一致=验收标准没定义清，
   先解决定义再收数据
2. **L0 用例过滤 = Pass^k 门禁**：标出 20 条左右核心用例，每次变更**全对才能
   发布**。Pass@k（k 次至少一次对）只用于探能力上限；上线回归必须 Pass^k
   （k 次全对）。hermes 对应物：guardrail manifest 预期 rc 全过才继续，即 L0
   实质，本条为其命名与纪律化
3. **评测集本身也要调优**：问句偏短偏模板化=分数虚高，还让你**低估优化手段
   的价值**（文章自述：简单集测出 +4.6pp、真实集测出 +12.7pp，同一手段），
   过早得出「没什么可改」。定期把评测集换成真实业务风格长句
4. **先修评测，再改 agent**：评分器 bug、用例与生产脱节、环境噪声，在结果
   数字上与模型退化一模一样。指标下降先查评测系统本身
5. **评测集与路由例句/FAQ 同源共建**：三处都要「真实风格问句+期望行为」，
   一份语料整理一次三处复用
6. 调优节奏：改规则 → L0 冒烟 → 全量回归 → 上线观察 bad case → 回填评测集

## 5. 应用场景对齐

模型选型 / 版本对比 / 回归测试 / 上线评估 / 效果监控 / 问题诊断——hermes 侧
对应：模型路由变更（model-fleet-migration）、profile 配置漂移回归、技能/规则
变更前后的可量化对比。

## 6. 主动性评测维度（2026-11-14 Proactive AI 6A 融合增补）

> 来源：Proactive AI for Superintelligent Agents 综述 §5 三层指标体系 + 裁决簇 A5
> （FUSION-VERDICT-20261114，存档 shared/research/20261114-proactive-ai-6a/，
> 溯源 M5-2/10/17/21/32、M6c-8、M6b-25、M6c-15、M6d-32、M7-1）。
> 收缩声明：综述 38 指标全量不可承受（单用户无标注源与统计力），收缩为机制层四 + 用户层二；
> 收缩依据见裁决 S1。操作判据正本：skill `proactive-6a-orchestration` §十。

评测 agent 主动行为（cron loop/雷达/自动推送/自主建卡）时，在任务效用层（既有后评价周报）之外加两层：

**机制层四指标**（产出怎么产生的）：

| 指标 | 口径 | 数据源 |
|---|---|---|
| 时机准度 | 该出手时出手/该沉默时沉默，双向计数 | cron 触发记录 vs 事后复盘 |
| 干预决策四分类 | act/ask/defer/silence 各自对错率 | 回执与消息日志打标 |
| 歧义澄清率 | 歧义任务先澄清 vs 猜测硬做的比例 | 任务书与首轮响应对照 |
| 约束保留率 | 打回重派后不重犯已指出问题的比例 | request_changes 历史 |

**用户层两指标**（对人净收益）：

| 指标 | 口径 | 数据源 |
|---|---|---|
| 净省力 | 解释时间+恢复时间+纠偏指令数变化 | 会话时间戳序列 |
| 打断成本 | 主动消息采纳/忽略/拒绝分布 | 出站记录与响应痕迹 |

**负陷阱必测（不作为也是正确决策）**：每套主动行为评测须含负陷阱场景——不该重跑的 cron、不该重复的推送、不该再问的澄清、不该自动执行的越权动作。只有正例（该做且做了）的评测集会把过度主动伪装成能力。评「认识推进」而非「流程完成」（调研卡验收以是否推进 underlying 问题为准）。

**沉默证据的处理**：用户未响应 ≠ 不需要（dismiss≠reject）——统计接受率时未响应单列，不当拒绝计数。

## 7. 评测成本工程与出题质检（2026-11-16 银翼增量融合）

> 来源：公众号「银翼AI评测室」《评测平台Token成本》mid 2247484705 + 《评测数据工厂》mid 2247484750 + 《数据飞轮》mid 2247484556，全文存档 `~/.hermes/shared/research/20261116-wechat-delta/corpus/`。

**双成本口径分离**：被测对象的 token 成本 vs 评测自身开销（判分/归因/合成/校验四区块，占比约 45-55/25-30/10-15/5-10%）必须分开记账——token-meter 现只记前者，evals 跑分自身烧的 token 无人单独计量；回归报告加一行「评测自身开销」。

**判分成本压缩三法**（业界实测背书：Databricks 成本 -72% 且 κ 维持 0.92）：
1. **Level 0-2 分级裁判**：Level 0 确定性硬断言（成本为 0，能算不问模型）→ Level 1 轻量模型初筛 → Level 2 旗舰模型只处理高分歧/边界样本。guardrail 探针全属 L0；baseline 判分可套分级。
2. **关键帧抽样**：长轨迹只保留①状态突变点②工具调用失败节点③最终输出（实测 45k→8k token）。
3. **判分结果缓存**：`Hash_traj = Hash(Agent Prompt + Tool Output Sequence)`，同构轨迹命中缓存则裁判调用归零（业界 40-60% 命中率）；baseline 复跑/回归幂等重跑直接受益。

**出题质检四闸门（便宜在前）**：①静态 Schema 校验 → ②反向推导闸门（独立裁判盲推 Prompt 意图 vs 出题槽位意图，低于阈值判废题）→ ③向量去重 δ=0.85 → ④裁判置信度方差过滤（Bootstrap）。反向推导闸门与方差过滤是集群空白——探针生产（人工+卡晋级）可补此流水线。

**覆盖矩阵自动补洞**：t-Way 组合优化（t=2/3 保证任意两两因子组合至少覆盖一次，压用例数）+ 空洞检测（理论矩阵 vs 已有测试集算填充率，高风险空槽自动生成 Target Slot）——六维覆盖矩阵从「盘点工具」升级为「自动补洞闭环」。

**BadCase 变体扩容算子（反事实五维）**：同义口语化/噪声注入/边界突破/隐式意图/多意图混杂，一个事故 → 10+ 变体；**步数红线 = 失败轨迹步数 + 2**（走得比出事时还绕，结果对了也判不合格，防绕远骗过用例）。与 X1 五要素模板配套使用。

## 8. 原始运行留证+可重评（2026-11-23 addyosmani delta 融合）

> 来源：addyosmani/agent-skills v0.6.17 evals/README.md:58-105 + PR #667@701e2cba
> （merge 18336b6e）。上游机制名 record once, regrade a changed rubric。

判据/评分器升级后，对历史运行**重评（regrade）而不重跑**——省生成成本，
且让「旧分数差 vs 新判据严」可对账。前提是留证完整：

- **留证在判分前落盘**：每次评分运行先落完整轨迹（全量 transcript 含
  工具调用）、用例原文、判据、时间戳、请求与实测执行模型，及逐文件
  SHA-256 哈希（技能文本与全部 staged 文件）。留证发生在生成时刻——
  未留证的旧运行事后不可重建
- **重评只许改期望项**：新判据对旧证据重评，只允许改 expectations /
  expected_output；改任务本身或篡改留证记录，在调用评分器前直接拒绝
- **重评结果标 historical（历史态）**：不算对当前版本的新测试；轨迹
  固定消除生成随机性，LLM 评分随机性仍在。每次评分尝试独立留档、
  永不覆盖
- **诚实边界（照抄上游语义）**：哈希摘要防意外改动，不防伪造——同时
  改证据与摘要即可绕过。评测体系文档必须原样写明此边界，不许把
  摘要说成防篡改证明

hermes 对应：guardrail-regress 已有 manifest 预期 rc（判据）与运行分离，
缺留证哈希层；新建评测线把「留证+可重评」当日设计项，不做事后补挂。

## 9. 技能级评测层（Skill Creator 2.0 融合，2026-11-23）

> 来源：Anthropic《Improving skill-creator》+ `anthropics/skills` skill-creator（一手源存档 `~/.hermes/shared/research/20261123-skill-creator-2/`）。与 §8 的关系：§8 管运行留证与重评，本节管「单个技能作为被测单元」的评测层。

车队现有评测覆盖模型/路由/护栏（baseline T1-T17、guardrail 探针、后评价周报），**缺单个技能的评测**：2026-11-23 机械扫描 827 个有效技能，基线 0 个带 `evals/`；首个试点 `failure-mode-playbook` 已建 3 用例并跑出正式 A/B（2026-11-24：with 1.00 vs baseline 0.17，delta +0.83，+46K tokens/例）。这留下一类盲区——技能改坏了只能等生产 bad case。

- **最小资产**：每技能 `evals/evals.json`（prompt / expected_output / files / checks）。跑批工具 `~/.hermes/evals/skill-evals/skill_eval.py`（init / run / report）。
- **两臂对照**：`with_skill` vs `without_skill`。基线必须无工具（`-t ''`）；否则模型会从全机可读的技能库 grep 答案，A/B 失效（实测污染：基线 160K tokens / 5 次工具调用后仍答对）。
- **指标**：pass_rate mean±stddev、time、tokens、delta。上游 analyzer 三问必须答：①哪条断言两臂都过（无区分度，删/换）②哪条方差高（可能 flaky）③时间/token 增量换来的通过率是否值得。
- **两类技能退役判据不同**：capability uplift 在「无技能基线追平」时可退役（模型已内化）；encoded preference 只在流程变更时更新，不因模型升级自动退役。
- **接线六维矩阵**：技能级 eval 是「任务能力 × 工具调用」两维的切片；评测自身开销按 §7 双成本口径单列，不混入被测技能 token。
- **承接路由面触发回归（2026-12-03 增 v1.3.0）**：技能 description（调度路由面）变更后的触发正例＋相邻负例回归，由本节 skill_eval.py 两臂对照现成承接——改一句 description 配两组 evals 用例的样板见 `skill-frontmatter-batch-editing` §七（上游 addyosmani #620/#823）。
- **评分运行环境隔离（2026-12-24 增 v1.4.0；来源：addyosmani/agent-skills v0.6.21 #838/3ce6762，scripts/run-evals.js:55-57 ISOLATION_FLAGS + evals/README.md:46-50）**：评分运行必须把用户配置与凭证排除在评分进程外——上游样板是 executor 与 grader 双侧加 `--setting-sources ""` 等隔离旗标，贡献者自己的 ~/.claude（CLAUDE.md/rules/skills/plugins/hooks/MCP）不再进入评分，「两个人评同一 case 测的是同一个技能」。承载环境声明：评测用 throwaway git 目录**不是 OS 沙箱**（本地跑行为评测须用无凭证容器/VM）；被忽略 settings 后 provider 变量改 shell 导出。本侧 skill_eval.py 调用 CLI 模型时同条款适用。
- **grader 只评技能可见增量（2026-12-24 增 v1.4.0；来源：#870/640c7a8，evals/README.md:142-146 judge 三版实录）**：judge 判据加严会埋掉两臂差异——上游三版迭代：加「regression guard」要求 → 两臂全 fail 把差异埋掉；加「keep-or-revert rule」→ 选票分裂 2/6 vs 0/6；终版只评「诊断+修复+新旧计时」→ 5/6 vs 0/6 全票区分。**grade only what the case can show**：judge 断言必须只测基线跳过而技能新增的步骤。
- **反模式**：只报通过率不报成本；用 1 条用例代表技能；断言写成主观描述（不可机械判）；改完不扩测试集。

## Pitfalls

- **只测分数不建资产**：跑一次评测不留数据集/指标定义=下次重跑无法对比，
  评测结果不可复现
- **拿 Pass@k 数字当回归依据放行**：探上限和管回归是两个口径，混用=放行
  标准虚高
- **评测集永不变更**：与生产脱节的用例会在数字上伪装成模型退化
- 指标计算口径与 eval-calibration 重叠时，以 eval-calibration 为准（单一权威
  源），本 skill 只管体系结构与运营纪律

## Related Skills

- **eval-calibration**——指标计算（ECE/Brier/κ/ASR 口径），本 skill 不管计算
- **skill-tuning-production**——skill 内容质量与 bad case 修复落点；其 §6 第 5
  步（回填评测）由本 skill 承接
- **radar-quality-control**——雷达报告质量诊断（报告产物侧）
- **harness-entropy-management**——agent 熵增治理（与评测互补的稳定性面）
