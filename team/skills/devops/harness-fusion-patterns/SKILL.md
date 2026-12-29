---
name: harness-fusion-patterns
description: "调研吸收外部Harness(BetterHarness等)优化Hermes时的机制速查与落地模式。"
version: 1.6.0
metadata:
  hermes:
    unattended: ok
    tags: [devops, research, agent-behavior, fusion, harness, governance]
    related_skills: [open-source-skill-fusion, codex-harness-patterns]
---

# Harness 融合模式知识库（Better Harness + HarnessEval + 统一治理框架）

> 来源：2026-08-21 两轮 Harness 融合实战（Better Harness v0.6.4 + HarnessEval-W arXiv:2608.16859），
> 以及 5 套 Harness（+Codex/DSH RC8/麦肯锡）合并为统一治理框架的全落地。
> 详细机制→源码映射见 `references/better-harness-harnesseval-patterns.md`。
> 增补（2026-09-11）：Harness Playbook（Can Bölük/omp 作者，经微信文章转引）五推论+五问评估地图，见 `references/harness-playbook-patterns.md`。
> 增补（2026-09-11）：openJiuwen 双维度 RSI 框架（华为 2012 实验室，源码 clone 验证 + arXiv:2607.15524 交叉），见下「RSI 速查」与存档 `research/rsi-fusion-20260911/REPORT.md`。
> 增补（2026-10-12）：SoL-Pi 四机制裁决矩阵 + 效率优化红线与三阶段（arXiv:2609.20519，调研存档 `/Users/YOURNAME/.hermes/profiles/worker-researcher/research/sol-pi/REPORT.md`），见下「SoL-Pi 四机制裁决矩阵」与「效率优化红线与三阶段」。裁决矩阵先行，实际写码接线另派子卡，本 skill 只记裁决不预建。
> 增补（2026-10-23）：HarnessPro 裁决（吸收 4 / 等效 9，零代码全落 skill 文本）+ Harness 落地 11 坑对照，见下「HarnessPro 速查与裁决」；存档 `~/workspace/research/harnesspro-fusion-20261023/`。

## SoL-Pi 四机制裁决矩阵（2026-10-12，裁决先行，未写码）

> 来源：arXiv:2609.20519《SoL-Pi: Recursively Scaling Auto-Research Loops for Efficient Agent Harness》（2026-09-17）+ NVlabs/SoL-Pi 源码（snapshots/SoL-Pi-main）。论文四效率机制，token -44.7~49.0%、成本约 -1/3、保留 93.7-94.3% 得分。完整裁决矩阵与逐条依据见调研报告 §三（REPORT.md:39-76）。

| 机制 | 一句话定义 | 本机裁决 | 裁决风险 |
|---|---|---|---|
| Action Fusion（动作融合） | edit/write 工具附带 follow-up 验证命令，harness 本地执行后一次性返回合并观察，省掉中间一轮模型决策。锚论文 3425 + 源码 `action-fusion/then-run.ts` | **已落地（2026-11-10 台账状态修正）**：平台工具层已原生提供 `then_run` 参数（write_file/patch 可携带验证命令，内容哈希守卫，exit code 与输出合并回结果）——形态与 Pi then-run.ts 等效。剩余动作：使用惯例入技能（编辑类操作默认用 then_run 融合验证，省一轮模型决策）。发现路径=本轮机械盘点，见文末「then_run 台账脱节教训」 | 工具调用失败时模型须重发整个调用修小错，可能反增 token。定位为高频小模式优化，量级有限 |
| Online Context Compact（在线上下文压缩） | 把「完成一个 plan 子任务」当候选压缩点，仅当未来节省能偿还重写 prompt cache 成本才压，带 window 保护、`minimumRequestsSinceCompaction` 冷却。锚论文 3428 + 源码 `online-context-compact/economics.ts` 的 `decideCompaction` | **增量补充，需改写**。采纳「节省收益 vs cache 重写成本」经济门思想骨架；**前沿 cache 经济（cacheWriteReadRatio=12.5）不适用本机 cc-switch**（本地代理不暴露 OpenAI 式 cache pricing 信号，Reddit 已警告对本地模型是 massive cache miss 配方）。落地前**须先实测本机 cache 命中率与重写成本重新标定**，四机制中最易负效果，**最大风险** | 照搬前沿比率＝省小钱毁缓存反增延迟。无本机测量数据前禁止接线 |
| ObservationPack（观察打包） | >10KiB 大工具结果本地存档，上下文只留稳定句柄+首尾摘录，第 3 次起用句柄替换，模型可按页精确取回。锚论文 3436 + 源码 `observation-pack/ledger.ts`、`observation.ts` | **增量补充，本机价值最高**。本机无「逐观察、句柄化、按需分页召回」观察层机制（会话级压缩是压平上下文，本机制保留可精确取回引用，层级不同不冲突，本机真实能力缺口）。纯本地、无额外模型调用、不中断运行，最容易安全落地 | 存档永不自动删（须配清理）；句柄失效须审计轨迹保底 |
| Evidence-Preserving Reducer（证据保留精简器） | 长日志首次阅读委派廉价模型产精简回执，回执每条引文对存档日志逐字 sha256 验证，通过才呈主模型，失败主模型看原文。锚论文 3540 + 源码 `evidence-preserving-reducer/receipt.ts` 逐字校验 | **增量补充，与集群红线兼容**。集群红线「LLM 调用禁绕 cc-switch」——廉价模型经 cc-switch 白名单路由即可兼容。与 hindsight 不重复：hindsight 是长期语义记忆召回，reducer 是「廉价模型先读 + 引文可机械验证」执行层机制。**唯一外发数据机制，须过 cc-switch 白名单 + SECURITY 等价审查后才可接线**。操作细则不复制于此——单一事实源挂 `grounded-citations` skill，此处只记裁决与指针 | 廉价模型转述失真；唯 sha256 逐字对账把「转述不可信」变成可机械验证问题 |

## 效率优化红线与三阶段（2026-10-12，SoL-Pi 治理主张裁决）

> 来源：SoL-Pi 论文治理节 + 微信文 75-79（红线原则）、129-147（三阶段）、119-125（swarm 教训）。完整依据见调研报告 §四（REPORT.md:79-88）。

1. **能力下限红线（采纳，并入本 skill 治理区）**：禁靠少干事省钱。提前停止、跳验证、删证据即淘汰。效率优化不得以降级证据强度为代价——与本机证据强度分级（Missing→Outcome 59-100 分）衔接，并入 `~/.hermes/profiles/_shared/06-observability/cost-governance.md` 口径。判据：每个机制须所有能力指标在预声明容差内 + 至少一项效率指标改善。
2. **落地三阶段（增量补充，方法论入本节）**：埋点按角色统计 token/延迟/工具字节/pass@k → 三期小步每期硬门槛：成功率不倒退、token 降 ≥15%、P95 延迟降 ≥10% → 回滚开关 + 漂移告警 → 把优化当 CI/CD。数字逐字在：≥15% 与 ≥10% 均按 SoL-Pi 论文预声明门槛引用。
3. **20-agent swarm 教训通则（采纳）**：派 swarm 前先优化单 agent harness，更多 agent ≠ 更好，会省钱的群才有性价比。锚论文 swarm 表（paper.txt:4155-4185，20 SoL-Pi worker 群 1127 周期 $60.11 vs 20 Pi 群 1366 周期 $82.12）。**n=3 小样本标注**：论文 swarm 表样本量 3，结论为 Outcome-supported 但弱，不可外推。

## When to Use

- 用户给微信文章/GitHub 链接要求"调研并吸收 XXX 的理念/设计/功能，优化 hermes agent teams"
- 需要评审或扩展 `_shared/diamond-quality-gates.md`、`verification-checklist.md`、`intervention-ledger.md` 等统一治理规则
- 需要做多套外部框架的冲突映射与统一合并
- 落地状态盘点/审计（audit-soul-rules.sh 生态）
- 涉及"递归自我改进/RSI/自改进闭环/失败归因分类"类融合与评审

## 核心速查

| 框架 | 核心模型 | 一句话铁律 | 详细 |
|---|---|---|---|
| Better Harness | 五维 Work Loop × 15 checks + 证据 7 态 + 评分上限 59/74/84/94/100 | "A configured capability is not observed use" | references §1 |
| HarnessEval | 四阶段 Plan/Route/Decompose/Verify + evidence tree digest 链 | 分数必须由可审计 evidence tree 支撑；fail-closed | references §2 |
| 统一治理框架 | 三环（生产/评估/治理）+ 证据谱系 S0-S4 + 质量门 G1-G7+Guardian | 分层适配：[已移除] 轻量，hack 最高+Guardian | references §3 |
| Harness Playbook (Can Bölük/omp²) | 系统软件五推论（单一权威/可信控制面/有界工作/显式兼容/视图投影） | "An agent harness is systems software—not a while loop" | references §4 |
| openJiuwen RSI | 双维度（Harness 优化+Artifacts 优化）× 六阶段闭环（基线→定位→提案→采纳→经验→归档）+ 四维优化对象（Prompt/Skill/Tool/Rail，源码实为 12 类） | 每份证据绑定版本；候选改动后必须重测；优化收益须泛化到未参与迭代的任务才算数 | 存档 `research/rsi-fusion-20260911/REPORT.md` |

## RSI 融合落点（2026-09-11，吸收 2 + 登记 2 + drop 2）

- **R1 失败签名分类学 → 已落地**：8 类 `sig-*` 轨迹签名词表入 `_shared/03-evolution-memory/output-contract.md` §3-6（四标签粗分类之下的细分归因，evo 聚类/月度聚合消费）。
- **R2 候选重测闸 → 已落地**：自改进提案落地即结构变更，入 `structure-evolution-rollback.md` 六步闭环第 2 步——"提案写得很对"不构成免测理由。
- **R3 失败资产化接线 → 登记**（<gap-id>）：五段式案例库与 evo 失败标签之间缺"标签→案例"转化触发；与 HoH H4 reopened 字段合并待裁决。
- **R4 Artifacts 优化回路 → downgrade 留档**：单机第二优化回路收益不抵编排成本（同 HoH H9 先例），worker goal_mode 已承载多轮打磨。
- drop：算力亲和（无 NPU 栈）、实验模式可视性（kanban 轨迹已等效）。
- 效果数字纪律实例：SWE-bench 61%→87% 等厂商数字**不可本机复现，全部按转引标注**——方向性结论（泛化到未参与任务）靠 RHI 论文独立双源交叉成立。

## 融合工作流（微信文章 → 落地，6 步）

1. **抓取**：curl + regex 提取 js_content div（`wechat-article-research` skill 零依赖路径）
2. **深读**：delegate_task 子代理 clone GitHub 仓库 --depth 1，按 SKILL.md → models → scripts → references 优先级深读，产出带 file:line 的 deep-dive 报告
3. **现状扫描**：机械 grep + sqlite 实测 Hermes 现状（严禁 LLM 主观判断）
4. **融合方案**：按"吸收/保留/不吸收"三分，零代码等效优先；**上游数字必须机械复现 ≥3 个关键数字再引用**。判定词与落地成色以 `article-methodology-fusion` 的「跨对象总规程」词表为准（吸收、收缩吸收、等效印证、记档待定、不吸收）；本轮不落地的记「记档待定」；在 AIStudio 仓内发起的轮次进吸收总账 `team/shared/research/absorption-ledger.md`，hermes 自主轮次留在宿主的 research 目录
5. **蓝军评审**：delegate_task 5-lens 对抗评审（事实核查/过度设计/遗漏/可行性/偏好对齐），critical+major 逐项修正后出 v2
6. **批量落地**：Tier 1/2/3 分层补齐 + 锚点优先级 + dry-run JSON + 从后往前插入 + 审计复验

## 关键 Pitfalls（两轮蓝军 critical 教训）

### 0. hermes 源码 patch 纪律：update=reset --hard，本地 commit 必被洗
kanban_write_sanctioned UDF 四次复发实证：修复 commit 73f7160a4e（9-10）与 65743b6ea4（9-11）均被次日 update 的 `reset --hard origin/main` 洗掉（reflog 实锤）。防复发唯一有效路径：`patches/` 登记 patch 文件 + update 后重放（apply→py_compile→gateway restart→CLI 写冒烟→update-safe 校验4）。详录 `research/rsi-fusion-20260911/udf-patch-discipline.md`。

### 1. 本地化改造必须显式声明"非源 schema"
方案 v1 自编 Intervention Ledger 的 9 类资产/6 类 cause 却标注"参照 intervention-ledger.mjs:3-32"——实测资产 4/9 一致、cause 0/6 一致。写"参照"就必须逐字段一致，否则写"本地化改造，非源 schema"。

### 2. 字段覆盖率 ≠ 关键词出现率
scan 声称 evidence_strength 覆盖 11/27(40%)，实测严格字段名 grep 仅 1/27(3.7%)——11 个只是含"evidence"单词（多为其他文件引用的附带短语）。字段落地率必须用精确字段名匹配。

### 3. 落地盘点必须容忍 grep 模式容错
终盘点 4 项误报"未落地"——grep 模式与文档写法不匹配（全角/半角、表格内空格分隔数字）。grep 未命中 ≠ 未落地，先宽松模式人工复核。

### 4. 新规则落地后必须登记索引
批量落地新 `_shared/` 规则后同步登记 `shared-rules-reference.md`，否则规则存在但索引不含。

### 5. 多方案融合先出 conflict-map 再落地
多份方案改同一文件（如 output-contract.md 被 2 个方案同时扩展）时，先列冲突点×合并策略×修改顺序（conflict-map.md），再串行落地。

### 6. 机械门下的 body 纪律=死文本（2026-09-17 GE 融合 critical 教训）

凡纪律写进任务卡 body 要求 worker 执行、而 worker 根本不会被 dispatch 的场景（如 parents 门控卡：任一上游非终态，child 永驻 todo），body 纪律是死文本——无人执行，却给方案装出「已容错」的假象。修法不是改文案：把容忍语义上移到**构图层**（parents 只挂硬依赖，软依赖写 body 不建边）或**运维层**（`hermes kanban unlink` 释放死边，内部自动 recompute_ready）。判据：每条新纪律问一句「它的执行者在真实机制下真的会被触发吗」，机制锚点必须出自源码而非文档自述。

### 7. 引用文件必须存在性验证，幽灵引用要根治不要绕过（2026-09-17）

方案引用文件前先 `find` 验证存在——skill/文档自述「已落地」的文件可能被 update 事故洗掉（实例：task-contract-guard.md、shared-rules-reference.md 双双仅存于引用）。根治=重建真实载体（如 shared-rules-reference 索引从 `_shared/` 全目录回填）或改指现存等价载体（如 12 项契约原文在 longhorizon-harness-research 附录），不是删引用了事。

### 8. file:line 引用写报告前必 grep 确认真实行号（2026-10-19）

调研抓的源码 dump 是 `sed -n '500,780p'` 这类区间输出——行号在区间内连续但写入报告时容易把「相对印象」当成精确行号（实例：harness2 经验 retain 写入 708-710，grep 实际在 701，蓝军抓出）。纪律：报告中每处 file:line 写入前 `grep -n "<符号>" <file>` 确认真实位置；从 read_file（自带 1-indexed 行号）读到的可直引。蓝军核查要准备 `references_checked` 的 grep 证据，单看原报告对照不算机械验证。

### 9. 能力契约以源码强制检查为准，不靠文档自述（2026-10-19）

写"四字段缺一不入库"这种契约断言前必须打开强制检查（如 `all(...)` / `assert ... in tree`）数字段。实例：harness2 EXPERIENCE.md 契约被原报初稿写"四字段强制"（cue/lesson/evidence/confidence），蓝军实测 confidence 不在 `all()` 检查列表里——实为三强制一可选。任何"严格"字样的契约断言都要 grep 源码确认有强制门，否则降级表述（"三字段必有，confidence 推荐"），不要把"建议填"升格为"必须填"。

## Related Skills

- **open-source-skill-fusion** — 融合主流程方法论（位于 default profile，orchestrator 侧只读）
- **codex-harness-patterns** — Codex Guardian/execpolicy 模式知识库（default profile）
- **wechat-article-research** — 微信文章抓取（curl+regex 零依赖）
- **adversarial-review-lens** — 蓝军 5-lens 评审纪律

## Harness² 速查（Google Cloud AI Research，2026-10-09 开源）

> 调研存档：`~/workspace/research/rsi-harness-20261019/`
> 论文：arXiv 2610.14224（v0.1.0，commit 1cfe254）。仓库 github.com/google-research/harness2。
> 8 组件可编辑面：system prompt / guardrails / memory / skills / tool guidance / scripts / subagents / middleware plugin。
> 核心循环：Propose → Probe（4k rollouts + 3k stages）→ Compose 三步递归。

**正面数据（论文本体）**：GLM-5+OpenCode 基线 64.2 → Harness² 75.7（+11.5）；步数 13.5→13.7 基本持平；案例 43.1→77.8。**反方数据（arXiv 2610.04433 "What Does a Harness Buy? Tokens, Mostly."）**：同模型换 harness pass@rate 差异在噪声内（±13% 翻转率），成本差 3×。**调和**：分数增益伴随成本放大，harness 选型应从分数视角换成本视角（缓存命中率差 94-99% vs 49-77%）。

**成熟度判定（自检六条）**：v0.1.0 / 零第三方复现 / 每任务 4× 推理成本 / demo 跑通 / pytest 5/5 / 预算账本恒等式成立 / 防作弊三道门真实存在。结论：「论文可信、工程能跑、生产没验证」。

**调研价值**：Harness² 8 组件可编辑面对账自家 SOUL/skill 结构的 P1-7（结构对账）；三道防作弊门（`core/context.py:399-518`）可零依赖 port 落本集群 evals，已落盘 `~/.hermes/evals/eval_grader_guard.py`（12 项标记、零依赖、8/8 PASS），后续接 run_probes.py / skill_manage 写入门。

## HarnessPro 速查与裁决（2026-10-23，吸收 4 / 等效 9）

> 智谱/清华唐杰团队 label-free RSI（arXiv:2610.26770，github.com/pzs19/HarnessPro，MIT）。集群第四波 RSI 系输入，与同日 RRSI 二轮正交（那边管 evo 管线本体，这边管派工卡与验收门）。完整裁决矩阵 + 硬数字锚（防转述漂移）：`~/workspace/research/harnesspro-fusion-20261023/FUSION-REPORT.md`。
> 配套输入：Harness 落地 11 坑（腾讯云开发者，茹炳晟原创=正典）——9/11 等效印证（记忆三要点/生成评估分离/可观测性/三失败模式/迭代论/人侧/企业约束/框架≠Harness/≠高级Prompt），2 项吸收进验收门。11 坑文中转引的第三方数字未回源，引用前须回源。

**四机制速记（全部零代码落 delegation-brief-format v1.9.0）**：

1. **三段工具预算**（吸收→§5）：economy/strict/finalize 三阈值 + worker 自律运行时契约（Hermes 无 PreToolUse hook 的零代码等效）；standard 档 14/26/44 锚 TB2-medium `policy.json`。
2. **五档配对 rubric**（吸收→§5.1）：compact/lean/standard/deep/research 按可观察特征选档；铁律=未描述验收器是质量未知非弱、未知证据默认 standard、数可分辨假设数不数文件数。
3. **帕累托三档输出**（吸收→§5.2）：方案类卡可选 Lite/Medium/Heavy 三档交付（Medium -53% 成本近持平性能，转述级数字引用前回源论文）。
4. **过程判据 + Requirement Ledger**（吸收→§2.1）：三态台账 implemented/unchanged-with-reason/blocked-with-evidence + 逐字符名比对 + 顺序/禁项检查；无现成验收命令先合成可执行测试（LLM 裁判失败召回 41.7%→合成测试 83.3%）。

等效不吸收：RTK 日志折叠（terminal 已有截断，折叠手法并入 §5）、消融协同论、11 坑中 9 项（对照关系见 FUSION-REPORT 矩阵 B 行）。
**消融警示**（HarnessPro 论文）：单抄一个机制（如只给 RHO 塞动态路由）省钱但掉点，机制协同才推帕累托前沿——本集群四机制同期落地即按此设计。

## 第五波速查（2026-11-10，RSI/harness 优化器自进化波）

> 存档 `~/.hermes/shared/research/20261110-rsi-org-harness-evolution/`（notes-A/B/C/D 四线 + FUSION-REPORT.md）。4 子代理调研线，其中 2 条死于收尾通道（供应商流中断）但语料完整，由 orchestrator 从转录机械打捞补写笔记——产物完好零重派。

**上游主浪（窗口 2026-09-15~11-10，全带 URL 见 notes）**：

1. **RSI 优化器自进化成波**：AIDE²（arXiv:2609.26457，held-out+OOD 泛化+奖励作弊率 55%→32%，RSI 泛化判据迄今最硬证据）；Skill∞（2610.35434，技能层 RSI，与本机 skill 治理直接同构）；Self-HPO（2610.22791，harness-策略共进化）；微软 Saddler 系列（ActiveSaddler 2610.00906 课程自适应 / ParetoSaddler 2611.02079 晋升-部署分离+质量成本双目标）；VERSE（2610.02616）/FreeEvolve（2610.09197）/MESH（2610.05300）；IDM（2610.13991 事前预测门，四域最高+46%）；Memento 3（2610.11794 重放接受门）；RSI-Opt（2610.32026 跨模型迁移两面证据）。
2. **Harness 优化自动化**：HarnessFlow（2611.06254，MCTS 搜 harness 配置空间）；AgentFlow（2604.20801，类型化图 DSL 合成多 agent 挖洞 harness，Chrome 10 个 0day 含 2 Critical）；CTXAgent（2610.34425 自控上下文）；实证两篇 2609.20804（组件级消融，反整体评估）/2610.34577（重思验证）；OpenAI 官方 harness-engineering 学科文（2026-02-11，基线漏录补录）。
3. **组织线**：Agensh（2609.26781 无中心 1024 agents，agent 数量=组织 scaling 维度）；AMOD（2610.27531 组织反事实审计）；**Loop-Back Authority（2609.14767：层级打回每次使开放产出清晰度 -0.14、hedging +53%，首稿无差异——损失全部来自打回环节）**；Meta-Team v2（2605.29790 组织层自进化）；Teams of Coding Agents（2610.17471 团队算力分配：盲目加 agent 成本 3-7 倍）。
4. **基线证伪**：METR 时间跨度页官方停更（metr.org/time-horizons/，2026-11-10 回源）+ 2610.12466 效度质疑。本机引用 METR「7 个月倍增」一律降级为历史数据；新引用用 Anthropic ~4 个月（When AI builds itself，2026-06-04，窗口外补遗）。

**本机裁决（逐条依据见 FUSION-REPORT.md）**：

- **吸收（零代码，本波已落）**：clef-jev 增菜单策划纪律+上游端点对照（JevCascade / vLLM systemone）；eval-calibration 增 ASR 测量效度节（2609.25173 / 2610.23254）；delegation-brief-format §2.3 开放式任务验收前移（Loop-Back Authority）；本节速查。
- **派卡**：llm-redteam v1.8.0 升级包（OWASP 2026 波次+ACS+ASI07+防御工程节）；MCP 扫描器基线扫描；held-out 泛化抽验并入 RSI 类卡验收（AIDE² 判据）。
- **登记待裁决**：受控并发 scaling 实验（Agensh，必带成本核算）；delegation 参数受控搜索（HarnessFlow 思路，适应度=验收通过率+成本）；IDM 事前预测门；AMOD 反事实审计。
- **等效已有**：OpenCode 后台服务化 ≡ multiplexer@8650；CLE 47.7%（模型内持续学习不可靠）⇒ 外置 skill/记忆路线正确性佐证；vLLM `/v1/systemone` ≡ clef-flash 三原语（决策服务标准化信号）。

**then_run 台账脱节教训**：平台工具层原生提供 then_run 在本地融合台账零记录（SoL-Pi 裁决停在「需改写」状态）直到本轮机械盘点才发现。教训：**工具层能力清单应入周期盘点**（fleet-artifact-sync 审计可选项），禁依赖被动偶遇发现能力变化。
