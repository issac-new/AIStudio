---
name: skill-tuning-production
description: Use when 写/审 SKILL.md、路由不准或规则修而复发：反例必配、bad case 五步法。
version: 1.3.0
author: orchestrator
license: MIT
platforms: [macos, linux]
metadata:
  hermes:
    unattended: ok
    tags: [skill-authoring, routing, prompt-engineering, bad-case, skill-fleet]
    related_skills: [skill-creator, failure-mode-playbook, skill-library-maintenance, agent-eval-system-design]
---

# Skill 调优生产化（焚诀）

> 来源：2026-11-13 微信三文调研（阿里投研平台 37 skill 生产化实战，岳元），存档 `~/.hermes/shared/research/20261113-wechat3-hermes-fusion/REPORT.md` §三。数字均为文章自述（未独立复现），引用时保留「文章自述」标注。

AI 批量生成 skill 快（文本生成），生产化慢（运行时组件打磨）——「能生成」距「能生产」隔着一整套工程体系：路由分得准、结构拆得省、规则写得狠、案例配得真、评测兜得住。本 skill 是这套工程体系的操作规范。

## When to Use

- 写/审/批量生成 SKILL.md，或改造 AI 初稿 skill 为生产级
- skill 路由不准（该命中的不命中 / 近义 skill 互相抢）
- 同一条规则修过又复发，拿不准改 prompt 还是改代码
- 单 skill 上下文膨胀、规则互相干扰
- **不用**：只做技能打包格式（→ skill-creator）；kanban 卡失败归类（→ failure-mode-playbook）；评测体系设计（→ agent-eval-system-design）

## 1. 运行时三成分模型（先立视角再动手）

skill 不是静态文档，是主循环里的运行时组件。任何修改先问「改的是哪种成分」：

| 成分 | 运行时行为 | 物理规律 | 优化方向 |
|---|---|---|---|
| 常驻索引（description/聚合索引） | 每轮常驻、参与路由 | 注意力稀释、缓存前缀 | 必须短、必须是路由条件、必须稳定 |
| 按需知识（正文/templates/references） | 命中后按需注入 | 只在被选中时占上下文 | 可以厚，但单一职责 |
| 外部确定性约束（代码护栏） | 不进上下文、系统强制 | 100% 可执行 | prompt 管语义，代码管边界 |

推论：生成快是因为它只是文本；打磨难是因为它是参与每轮路由与注意力分配的运行时组件。

## 2. 生产级五条判定标准

1. **可路由**——口语化问题能被准确分派（不是「看起来专业」）
2. **可治理**——规则分层、有唯一权威源，改一条规则不动几十个文件
3. **可溯源**——数据与判断可追溯到来源，缺口显式披露
4. **可评测**——每层有可回归的评测集，改动前后可量化
5. **可迭代**——bad case 有明确归因路径和修复落点

## 3. description 路由条件式写法（最普遍做错的一条）

- description 的**唯一职责**是让模型判断「当前问题要不要加载我」。命中后正文整体注入——能做什么、怎么做，加载后自然知道。写功能简介是双重浪费：对路由判别无增量，又为加载后才用的信息付每轮常驻 token
- 只写三件事：**何时该用我 / 何时不该用我 / 产出物是什么**。短和准是两个独立要求：过短过泛（"help with backend"）任何相关问题都触发；过长是功能简介回潮
- **反例（not-to-use）必配**：近义技能的路由错误绝大多数发生在边界上，负样本是划边界最直接的方式。文章自述数据：描述不带反例路由准确率 73%→53%，补上反例升 85%、响应时间-18.1%。写法参考本 skill 的 When to Use「不用」段
- 聚合索引层的表格化形态：路由表设「触发场景 / 不适用场景 / 模板路径」双列
- 工具描述同理：调试 agent 优先检查工具/技能定义，选择错误多数出在描述不准确，不在模型能力

## 4. 三层套件与一处定义

平铺结构（每个 skill 大而全）三宗罪：规则重复+版本漂移（模型行为随路由结果摇摆）、token 浪费、改一条通用规则动 N 个文件。根因是 Context Rot——问题通常不是窗口不够长，是信息密度不对。

生产级结构：**L1 基座**（跨业务共性规则，唯一权威源）→ **L2 聚合索引**（子能力路由表+执行步骤）→ **L3 模板**（单一职责的工作流）。每层只写自己这层的增量，层间显式声明互斥：基座声明「业务 SKILL 不重复列出本基座已规定内容」，模板开头声明「已遵循基座全部铁律，以下仅列增量约束」。

- **一处定义、处处引用**：同一条规则出现在两个地方=双事实源，版本各自漂移后模型面对矛盾指令行为不可预测。复杂规范标注「本节为唯一权威定义源，任何业务 SKILL 不得重复或改写」。落点不唯一，bad case 永远修不干净（修 A 漏 B）
- **按需加载必须配显式禁令**：「只读所选子能力对应文件，严禁一次性读取全部模板」——没有禁令模型会图省事全读一遍，按需加载退化回全量注入
- **缓存友好**：常驻层稳定=前缀缓存命中（读取折扣可达 90%）；模板按需追加在稳定前缀之后不破坏缓存。稳定的大基座比频繁变动的小提示实际成本更低
- 按需加载的连带成本：循环里多「读文件」步骤，迭代上限要相应调高
- **规则落点受模型能力约束**：弱模型对已加载 skill 正文遵循度差时，把规则放主提示词是可接受妥协——但要记账，模型升级后及时清偿，否则临时妥协沉淀为永久债务（与「意图分类放心用小模型、承接正文的主模型不能省」是一体两面）

hermes 同构映射：`_shared/` 各层文档=L1 基座；各 profile SOUL 的引用节=L2；skill 正文+references=L3。既有纪律「SOUL 不复制 shared 正文只放路由规则」与本节同源——本节补的是「禁止复刻」条款的显式写法。

## 5. 意图/路由层四条（路由先于 skill 本身）

1. **按范式切分，不按话题切分**：话题天然共享语义空间（同一问句同时命中两个话题），按话题切的意图树必有「黑洞意图」（什么都往里吸）与结构性混淆——这是结构问题，例句和提示工程救不了。范式（做事方式）才是互斥的。两级路由把「几十选一」拆成「几选一+技能内表格路由」，每级在自己分辨率内工作
2. **黑洞审计信号**：某类目 precision 显著低于其他类目且错误来源分散→结构性混淆，重切树；错误单向集中在某一行→边界问题，补例句即可收敛。混淆矩阵是最直观的诊断工具
3. **例句（few-shot）买的是确定性，不是准确率**：文章自述 +2.4pp 准确率不惊艳但兜底率 4.59%→1.08%、P95 延迟减半。判别边界由例句和规则给出，抽象描述划不出相邻意图的界线
4. **旧系统最值钱的资产是判别规则**：迁移/替换新旧系统时，把旧系统的边界裁决判例提炼合入新分类规则（文章自述：准确率主力 +10.27pp 来自旧系统判别经验而非例句）

窄判别任务（路由/分类/打标）用小模型——判别边界由例句和规则给出，模型规模不是瓶颈。hermes 落地即 clef-flash 本地决策服务（:8000），本条为其架构依据。

## 6. bad case 五步法

1. **归因分层**：意图分错（路由层）/ 规则冲突（架构层）/ 规则缺失（模板层）/ 根本不是 prompt 问题（工程层）。别条件反射改 prompt
2. **落点选择——prompt 还是代码**：判据一句话「确定性约束编码化而非文档化」。确定性约束（次数上限、范围强制、编号分配、迭代上限）下沉为代码护栏；语义性约束（怎么呈现、多深）留 prompt。**同一 bad case prompt 修两次仍复发，就该代码化**。护栏形态：超限后工具只返回提示文本不再注入完整结果——模型不听话系统也兜得住
3. **落点唯一**：跨业务共性入基座，业务特性入模板，绝不双写
4. **配 ✗/✓ 对例**：每条新硬规则必须带真实错误示例与正确示例。抽象规则表达「是什么」，示例表达「怎么做」；LLM 对可模仿样本的遵循度高于抽象约束
5. **登记自检+回填评测**：规则进「交付前自检清单」让模型输出前自查；case 进评测集，防修 A 坏 B

增强型规则（抬上限）另配**适用性分级**：强制适用/条件适用/不默认适用——纠错型规则要狠（枚举封死），增强型规则要准（给足适用边界）。

## 7. 规则写作五范式 + 一条底层原则

1. **术语先行**：核心术语先定义再使用，杜绝规则内部指代歧义
2. **铁律分级**：「违反即失败」的最高优先级与建议项分开写，让模型知道哪些不可协商
3. **防御性枚举**：把模型可能的自由发挥逐一列为禁止项（排版美化变体、拼接伪造、格式改写）。规则没封死的自由度，模型有用掉的风险。把工具真实返回结构贴进规则当教材，明确唯一合法字段
4. **降级预案**：规则要适配真实交付形态——渲染失败给文本降级、流式无法中断确认给同轮披露、前端渲染器的物理约束（如节点字数上限）翻译成文字规则
5. **✗/✓ 对例**：每条硬规则配正误示例

底层原则——**标识符稳定**：编号/UUID/hash/文件路径在压缩、改写、汇总等上下文加工中原样保留，改错一位下游即失效。

## 8. 知识/约束从旧系统迁移时的清单

- 判别规则（谁归哪类）> 语料 > 代码
- 改写是公共前置：改写后的规范输入同时服务分类与检索，一次改写两处受益
- 确定性逻辑外置：能相似度检索/规则判定解决的不进 LLM——模型负责推理，外部系统负责状态和边界

## 9. Skill Creator 2.0 工程闭环（2026-11-23 融合）

> 来源：Anthropic 官方《Improving skill-creator: Test, measure, and refine Agent Skills》+ `anthropics/skills` 的 `skills/skill-creator`（SKILL.md 32,987 字符、scripts/ 9 个、agents/ 3 个、references/schemas.md）。一手源存档 `~/.hermes/shared/research/20261123-skill-creator-2/`。与本文关系：§3 管 description 路由、§4 管分层；本节补「技能要能被测量、能回归、能被模型升级淘汰」的闭环。文章转述里的 `agent-skill-bench` CLI 与「200-800 Token 决策树」在一手源中不存在，不按文章口径落地。

### 9.1 两类技能，两种淘汰信号

| 类型 | 定义 | 该测什么 | 何时退役 |
|---|---|---|---|
| capability uplift | 教模型做原本做不到/做不稳的事 | 加载 vs 不加载的通过率差 | **无技能基线追平** = 模型已内化，技能可退役（不是坏了） |
| encoded preference | 模型本来会做，但流程要按团队约定走 | 流程忠实度（步骤/顺序/产物形状） | 只在流程本身变更时改，不因模型升级自动退役 |

推论：评测不只为「证明技能有用」，也为「证明技能已经不需要」。没有基线的 eval 会把过时技能永久留在索引里，持续付路由与 token 成本。

### 9.2 最小评测资产：`evals/evals.json`

上游 schema（`references/schemas.md`）：`skill_name` + `evals[]`（`id` / `prompt` / `expected_output` / `files` / `expectations`）。Hermes 移植版把 `expectations` 落成可执行的 `checks[]`：

```json
{
  "skill_name": "example-skill",
  "evals": [{
    "id": 1,
    "name": "module-missing",
    "prompt": "……只输出 JSON：{\"mode\":\"FM-XX\"}",
    "expected_output": "FM-R6",
    "files": [],
    "checks": [
      {"id": "mode", "type": "output_json", "path": "mode", "equals": "FM-R6"},
      {"id": "action", "type": "output_regex", "pattern": "import|冒烟|模块"}
    ]
  }]
}
```

支撑工具：`~/.hermes/evals/skill-evals/skill_eval.py`（`init` / `run` / `report`；checks 支持 output_json / output_regex / output_contains / file_exists / file_contains / file_regex / command）。断言优先机械可判；写作风格、设计审美这类主观技能用人评，不硬凑断言。

### 9.3 两臂对照与基线污染（Hermes 实测）

- 两臂：`with_skill`（技能在隔离 profile 的索引里）vs `without_skill`（清空技能并传 `-t ''` 无工具）。
- **基线必须无工具**：Hermes 的技能库在全机可读，基线若保留 terminal/read_file，模型会 grep 技能库抄答案（实测：有技能 50K tokens 给 FM-R6；无工具基线 2.2K tokens 给 FM-DEP；不隔离工具时基线也能读到技能并答对，A/B 失效）。
- 用专用 `skill-eval-sandbox` profile（config 从源 profile 复制、skills/ 只放被测技能），不污染生产 profile。
- 指标不止通过率：time/tokens 同记。技能提升 10pp 但多烧 40K tokens，是产品取舍不是自动胜利。
- 首个正式 A/B（2026-11-24，`failure-mode-playbook` 3 用例）：with_skill **1.00 ± 0.00** / without **0.17 ± 0.24**，delta **+0.83**，代价 +46K tokens/例——基线远未追平，技能不退役；单 run 方差大，正式结论跑 `--runs 2+`。

### 9.4 触发优化（description 的回归测试）

- 20 条 query：8-10 条 should-trigger（不同说法、含不点名技能的表述）+ 8-10 条 should-not-trigger（**near-miss**：共享关键词但该走别的技能/直接做）。
- 60% train / 40% held-out test，每条跑 3 次取触发率，最多 5 轮；**按 test 分数选优**，防过拟合。
- 官方在 6 个文档技能上实测 5 个触发提升（一手源数字）。Hermes 的 `<available_skills>` 索引常驻，description 上限 1024 字符；保持 40-200 字、含「Use when/触发」与 not-for 边界，别写功能简介。
- 负例太容易（如给 PDF 技能配「写斐波那契」）= 没测；负例要真的能骗过关键词匹配。

### 9.5 技能解剖门槛（机械）

- SKILL.md < 500 行；超出就拆 `references/` 并给读取指引。
- `references/*.md` > 300 行加目录（Contents/目录/TOC）。
- `name` = 目录名、kebab-case、≤64 字符；description 1-1024 字符、不含 `<>`。
- 相对链接必须指向存在的文件；`scripts/` 只在「跨用例重复出现 ≥3 次」时抽取，不预建空目录。
- 门禁工具：`python3 ~/.hermes/bin/skill-anatomy-lint.py --strict`（error 即 rc=1）。
- **示例命令照写可用门（2026-12-24 增 v1.2.0；来源：addyosmani/agent-skills v0.6.21 #872/#841/#849）**：SKILL.md/文档示例里的命令须按**读者安装后状态**实跑验证，不按作者环境成立即收——上游三例同型：size-limit 缺 preset 直接不可用、depcruise init 默认 warn 致循环导入 exit 0 假绿、`npx migrate-check` 是 npm 保留占位名不可运行。判据：示例命令在干净安装态（读者装完依赖、零额外配置）照写执行 rc=0 且语义生效才算合格；「本机能跑」不算数（作者环境残留预设/配置会掩盖缺步）。与既有面分工：SOUL 命令手册约定与 swarm-yuan 出口门只要求「可直接 copy-paste 执行」，本条补的是验证协议（干净安装态实跑）；与 release-gates-and-safe-rollout 回滚演练门同构（未实跑过的机制按不可用处理），该件管发布决策面不重复落。
- **校验比对按消费者实际读出的值（2026-12-24 增 v1.2.0 思想注记；来源：addyosmani/agent-skills v0.6.21 #885，scripts/lib/skill-lint.js:231-263 yamlScalarValue）**：校验器与 frozen 验收断言结构化文件（YAML/TOML/JSON frontmatter）的值时，按解析后实际读出的值比较，不按原文文本照写比较——上游把 description 比对从文本照写升级为解析值比较，修掉假阳（转义/尾引号/` #` 注释截断）与假阴（注释截短值漏检）。本侧落法：验收命令写解析读值断言（如 `python3 -c "import yaml; assert yaml.safe_load(open(f))['version']=='X'"`），原文 grep 只作初筛不作终判。思想注记：实现不吸收（宿主特定，本侧校验器自建）。

### 9.6 迭代循环与反模式

循环：快照旧版 → 用旧版当 baseline → 只改痛点 → 重跑同一批用例 → 人看产物再决定 → 扩测试集。反模式：为少数样例过拟合（「只在 eval-0 上变好」）；堆 MUST/全大写（yellow flag，先解释 why）；只读最终输出不读 transcript（看不到模型在绕路）；改完不扩测试集（下一轮模型升级又靠猜）。

## 10. 场景话术内建验证纪律（AgenticOps 合集收缩吸收，2026-12-27）

> 变更记录：v1.2.0 → v1.3.0（2026-12-27，AgenticOps 合集收缩吸收与同源引用落地，卡 <card-id>）。

- **M7800-4 场景示例三段验证话术检查项**：写技能文档的场景示例时，写操作、配置变更、告警通知、资源创建类示例不能只给「一句话直接全做完」的话术，要内建下面三段验证节奏；纯只读查询类示例直接执行并回读结果即可，不强制套预演段。
  1. 先给配置不执行，或小样本先试：先让 agent 列出将创建/修改的对象清单与参数供核对（不执行写操作），或先写入少量测试样本验证通路。示例话术里明写「先列出配置清单暂不执行」或「先写几条测试日志」。
  2. 确认后分段执行：使用者确认坐标与参数无误后再执行；多环节任务按依赖顺序分段推进（如采集上报 → 建库与索引 → 查询 → 告警），不一口气全量提交。
  3. 各环节分开核验：配置、执行与结果送达分别验证，不靠一条「完成」回执打包宣称成功。
  - 原文锚点与保真度说明：`2247587800` L164-L166「写入几条测试日志，再查询 ERROR 日志并按 service 统计数量，验证写入和查询结果」；L215「规则配置、执行和通知送达需分别验证」；L248「先验证查询，再发布到 prod-web」。父卡矩阵将本条概括为「先 dry-run、分段验证」，原文未出现英文 `dry-run` 字面词；本处按原文「测试先行/先验证再发布＋分别验证」语义落地。
  - 对例（呼应 §7 范式 5）：
    - ✗「在 prod 直接建日志库、索引和告警并启用。」
    - ✓「先列出将创建的日志库、索引与告警参数供确认，暂不执行；确认后分段创建，先写 3 条测试日志并查询核对字段与统计数，再启用告警并分别回读规则状态、触发记录与通知送达回执。」
  - 收缩：只落场景示例写作检查项，挂接 §9.5 技能解剖门槛人工审项；未新增自动 lint 规则。

#### 本节落地成色与默认行为变更（逐条）

| M-id | 语义落地 | 机制落地 | 效力落地 | 默认行为变更 |
|---|---|---|---|---|
| M7800-4 | 是 | 未达（纯技能条款/模板，未接自动门禁或脚本） | 待首次实战坏样本检验 | 无 |

## 11. 同源等效印证引用索引（只加引用，不新建机制）

> 本节仅为外部合集「等效印证」机制的来源对照索引，不新增、不修改任何机制规则。执行正本见「既有正本」列文件与锚点，正文口径以正本为准。成色与边界：既有机制的语义与机制面沿用各正本（本轮未改其条款）；本轮效力未重测；引用锚本轮已落盘并通过 grep 核验。默认行为变更：无。

| M-id | 来源 mid | 机制摘要（裁决矩阵原文） | 既有正本文件（相对 ~/.hermes/） | 既有锚点（正本原文片段） |
|---|---|---|---|---|
| M6896-4 | 2247586896 | 数字员工定制（默认规则+Skill+MCP 组合） | `skills/devops/agent-profile-lifecycle/SKILL.md` | ## Creating a New Profile (Complete Workflow) |
| M7425-3 | 2247587425 | 语义层四步（事实模型→ContextModel） | `skills/devops/ontology-resource-selection/SKILL.md` | ## 拿资产：registry 用法 |
| M7800-1 | 2247587800 | 8 技能全生命周期+渐进式上下文披露 | `skills/skill-recall/SKILL.md` | ## 怎么做 |
| M7800-2 | 2247587800 | 一句话业务目标→多技能流水线 | `skills/devops-worker/pua-methodology-router/SKILL.md` | ## Phase 1：任务类型 → 起始方法论 |
| M7800-3 | 2247587800 | 浏览器控制技能配合验证 | `skills/software-development/dogfood/SKILL.md` | ### Phase 3: Collect Evidence |
| M7800-5 | 2247587800 | 凭证多模式+profile 切换 | `skills/devops/agent-profile-lifecycle/SKILL.md` | ### 1. Create via 'hermes profile create' |
| M7800-7 | 2247587800 | 技能推荐分级（query 必装其余按需） | `skills/devops/skill-library-slimming/SKILL.md` | ## Three structural moves |
| M9331-1 | 2247589331 | 按岗位分岗的专家模板 | `skills/devops/agent-profile-lifecycle/SKILL.md` | ## Creating a New Profile (Complete Workflow) |

## Pitfalls

- **批量 AI 生成 skill 的默认产物就是平铺大而全**——生成后必须过 §2 五条标准逐项验收，不验收直接上线=路由/膨胀/不可信三类问题排队来
- **反例缺失是最常见单点缺陷**：审 skill 先看 description 和路由表有没有 not-to-use 面
- **把「评测集分数高」当「没问题」**：简单集虚高且让你低估优化手段价值（→ agent-eval-system-design §评测集调优）
- 修改别人 skill 时先查它是否他 profile 实体的 symlink（skill_manage patch 报 not found 即是），在 orchestrator 侧建可写承接技能，勿手改共享存储
- **AI 味的系统性来源之一是技能间规则冲突，不是文笔**（CCFA-Skills v0.11.0 实证：写作要求删自辩 vs 评审模板要求补局限 vs 检索义务要求再找线索——三条规则打架产出防御性文风）：bad case 显示「AI 味」时先查当前加载的技能集合里哪两条规则互相打架（消冲突/定优先级），再考虑逐句润色；审新 SKILL.md 规则时同步扫描既有相关技能的冲突面（来源 2026-11-19 CCFA-Skills 批次融合，存档 shared/research/20261119-researchstudio-idea/supp2-batch-notes.md CS-6）

## Related Skills

- **skill-creator**——Ekko 技能打包格式与生命周期（本 skill 管内容质量，不管打包）
- **failure-mode-playbook**——kanban 卡失败模式归类（本 skill §6 是其「怎么修」的落点判据补充）
- **agent-eval-system-design**——评测集设计/调优/L0 门禁（本 skill §6 第 5 步的承接面）
- **skill-library-maintenance**——技能库结构与去重（本 skill 管单个 skill 的内容质量分层）
