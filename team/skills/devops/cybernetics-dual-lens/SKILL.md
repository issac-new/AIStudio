---
name: cybernetics-dual-lens
description: Use when designing watchdogs, gates, or rejection policies.
version: 1.6.0
metadata:
  hermes:
    unattended: ok
    tags: [cybernetics, control-system, governance, design-lens]
    related_skills: [failure-mode-playbook, cognition-lattice, kanban-orchestrator]
---

# Cybernetics Dual Lens（控制论双书透镜）

> **完整触发语义**: 设计/评审 watchdog、验收门、打回策略、派工制度、指标上线、fallback、复盘系统性事故时加载本速查表，用钱学森《工程控制论》+金观涛《控制论与科学方法论》21 主题透镜过一遍再落稿。
> 来源: 2026-09-07 两书全文级调研（钱书 → `workspace/research/engineering-cybernetics/`；金书 2025 万有引力版 → `workspace/research/cybernetics-methodology/`）。本 skill 是速查层；完整论证与原著页锚在两个 concept-extraction.md。

## 定位

- **钱书 = 工程数学层**：怎么造回路（能观测性/自寻优/采样/冗余的硬技术）。
- **金书 = 方法论哲学层**：为什么这样设计组织与认知（可能性空间/稳态/黑箱/智力放大）。
- 两书独立得出同一结论时（会师）置信度最高，优先引用。

## 21 主题速查表（触发场景 → 用哪条）

| 触发场景 | 主题 | 核心判据 |
|---|---|---|
| 设计监控/告警 | 金·半反馈 vs 完整负反馈 | 告警必须可积累（登记→跟踪→复测），否则是半反馈（保险丝模式） |
| 设计 watchdog | 金·超稳定系统 | 靠不稳定维持稳定；修复机制自身失效=静默失稳→交叉互检，勿无限叠层 |
| 验收标准写法 | 金·理论清晰性=信息量 | 每条验收须二分可答通过/不通过；"要完善"=0 信息量禁入 |
| 打回 worker | 金·反馈过度 | 打回必附方向+边界（改什么/不改什么），防两极端振荡 |
| 打回前判断 | 金·可判定条件 | 验收失败≠产出错误，先查判据/环境/可复现性 |
| 派工任务书 | 金·通道容量+信息衰减律 | 只放该任务需要的 context；附原文锚点不做二级转述 |
| 选 assignee | 金·智力放大 | 选人=小范围选择放大为方案选择；看该域验收通过率（M/m） |
| delegate 链路 | 金·共轭控制 | 派工=L，验收=L⁻¹；缺验收变换=链路不闭合（自述不可信） |
| 多源调研/Checker | 金·滤波六法 | 通道各环节尽量不同（曾参杀人）；同模型自审无效 |
| fallback 设计 | 金·远缘繁殖 / 钱·异构冗余 | 同构板凳防不了共因失效（两书会师） |
| 指标上线 | 金·滤波+钱·噪声过滤 | 先过滤再反馈：窗口/样本量/置信度声明（两书会师） |
| 观测周期 | 金·反馈速度律 / 钱·采样定理 | 观测须快于被控对象漂移（两书会师） |
| 盲区治理 | 金·可观察变量限制 / 钱·能观测性 | 先开变量再谈治理；不测量则循环无效（两书会师） |
| 失败复发分析 | 金·有记忆的控制 | 记忆=排除已证伪状态；失败不打标=无记忆随机控制 |
| 排除表维护 | 金·记忆陷阱 | 记忆会错误排除→failure-mode-playbook 需复核周期 |
| 验收范围 | 金·可能性空间 M/m | 控制到足够小的范围即成功；追求唯一实现路径=一个网眼捕鸟 |
| 事故爆发分析 | 金·自繁殖 | 查负反馈抑制机制是否被破坏；临界值思维做容量规划 |
| 组织演化 | 金·自组织五特征 | 组织核心决定形态（上梁不正下梁歪）；不可逆→早期质量门槛高 |
| prompt 设计 | 金·黑箱认识论 | worker=黑箱：只谈输入输出，禁内部状态诛心断言（不可证伪） |
| 预算估计 | 钱·摄动灵敏度 | 预估轮次=对复杂度估计误差的显式裕度 |
| 规则防博弈 | 钱·多指标约束 / 金·Goodhart | 单指标必被博弈，Pareto 多指标 |
| 设计降档/限流/退避/静默窗 | 金·超稳定系统 + 可观察变量 | 阻尼规则自身诱发饿死（见判例节二） |
| 出审批卡/等待卡/block 卡 | 门可执行性四判据（判例节三） | 不可执行的卡永不出；等待理由必须引用触发值 |

## 判例节：门禁唯一裁决点（检测/裁决分离）——2026-11-14 增 v1.1.0

> 来源: OpenExecutive 增量调研必吸收 B1（上游为开源 agent 运行时 SenteLabs/OpenExecutive，main@f76e5095，2026-11-13；报告 `workspace/research/openexec-delta-20261113/openexec-delta-20261113.md` §四.1/§六 B1）。
> 上游锚: `orchestrator/levels.py:1-36` docstring L20-22（「Nothing outside this module refuses or holds a step on its own … pr_checks.py fails a change that adds a refusal anywhere else」）+ `levels.py:192-215` decide() + commit #813@2525224f（「refusal or cap added outside levels.py」收编声明）。演进链: #706@e8919b31 → #733@8bff7077 → #813。

设计或治理门禁（scan/gate/审计/watchdog/审批）时过三条判据：

1. **检测器只上报不裁决**。一切 check（注入扫描、越权检测、审计钩子）的产物是「报告一个事实」。检测器自带拒绝权即裁决散布，门禁语义随实现处各自漂移。
2. **裁决集中单模块，异常路径 fail-closed**。准/拒只有一个模块说了算。该模块 Never raises: 裁决路径任何异常一律按拒绝处理（转人审卡），不按放行。上游 decide() 四分支即此形态: STRANGER/NOT_OWNER→CARD；他人 AI app→CARD；否则 TRUST→RUN、其余→CARD。
3. **「在裁决模块外新增拒绝」必须过一条显式检查**。上游用 CI 承载（pr_checks.py 对散布 refusal 直接判红）。本侧无此 CI 时用协议 lint 或评审 checklist 承载: 改动新增任何拒绝分支，须显式回答「裁决是否仍只在一处」。

✗ 反例（本侧实证，报告 §六 B1 核验）: action-gate（yaml 门）、protected-file-approval、fail-closed gate、hooks 各自实现拒绝逻辑，无「裁决权只许一处 + 新增散布=机械红」约束。散布裁决的通病是一处语义漂移、全局门禁不可推理（action-gate-yaml-failclosed-triage 类排查卡即此病）。
✓ 正例: 拒绝分支全部收口进一个 decide()，异常即 card（上游 levels.py 形态）。

与速查表的关系: 本判例是「金·超稳定系统」行（修复机制自身失效=静默失稳→交叉互检）在门禁架构上的具体化。裁决点唯一且 fail-closed，门禁整体行为才可推理。

**检测器形态: GATE_RE 门漂移扫描（判据 3 的机械执法）——2026-11-17 增 v1.3.0**

判据 3「裁决模块外新增拒绝必须过一条显式检查」在上游是一条 CI 检查 `check_one_gate`: 对 diff 的**新增行**扫散布门模式，命中即 FAIL。要点:

- **扫描范围**: 包内 `.py` 文件的**新增行**（非全文件重扫），**排除唯一裁决模块本身**（上游 `orchestrator/levels.py`）——检测的是「门新增在裁决文件之外」这一**门漂移**事件，不是「门存在」。
- **正则模式清单**（上游 GATE_RE 原文，按语义四组——第 4 组 2026-11-22 v1.4.0 增）:
  1. 拒绝语义: `status_code\s*=\s*403` / `\bnot (?:allowed|permitted)\b` / `\bisn't allowed\b`
  2. 身份门槛: `\bprincipal_only\b` / `\bPRINCIPAL_ONLY\b` / `\bOWNER_ONLY\b` / `only the (?:account )?(?:owner|principal)\b`
  3. 频率封顶: `_PER_DAY\b` / `_per_day\b` / `\b(?:daily|per-day|per day) (?:cap|limit)\b` / `\b(?:cap|limit) reached\b`
  4. 功能自述限制语（字符串字面量）: `"…can only…"` / `'…may only…'`——字符串字面量里的 may/can only；上游注释原文「A 'can only' reason in a message a feature writes for itself」: 功能自己写给用户的限制文案（「此操作仅限所有者」类）同样是门，写它就要过豁免/waiver 通道
- **豁免通道两条，均须显式**: ① 行尾 `# input-safety` marker——真输入校验（防注入/防畸形参数/防错地址）不是对人裁决，标注即豁免; ② `Gates: n/a - <理由>` waiver 行（写在 commit message 或 PR 描述，整行正则匹配）→ 直接 PASS（waived）。不存在无理由的静默豁免。
- **FAIL 文案即指路**: 同时给出两条豁免通道写法与命中位置（file: 行内容截断 80 字符），逼加门者二选一——收口进裁决模块，或亮明豁免理由。

上游锚: ForeactLabs/OpenExecutive `scripts/pr_checks.py:205`（GATE_MARKER 豁免 marker）+ `:210-222`（GATE_WAIVER_RE/GATE_RE 定义——v1.4.0 行号刷新自旧锚 :205-215，本窗口 +4 行扩入 may/can only 字面量族）+ `:447-467`（check_one_gate，刷新自旧锚 :449-464；随 #813@2525224f 落地入 v0.7.4）; HEAD 223fd38d（2026-11-17 调研 <card-id>）→ e22e9b23（2026-11-22 调研 <card-id>，报告 `~/.hermes/shared/research/openexec-delta-20261122/REPORT.md` §6 N2 / §7 M4）。本侧无该 CI 时用 grep 脚本或评审 checklist 对新增行扫同族模式承载（判据 3 的本地等价物）。

## 判例节二：阻尼规则防饿死（抑制器自身成为失稳源）——v1.2.0 增

设计任何阻尼规则（降档/限流/退避/静默窗/打断预算）时配两件强制附件：

1. **豁免底线**：设 never-suppress 类（安全/urgent/漏报不可承受的流量），绕过阻尼直达。阻尼规则运行起来必然向沉默漂移，没有底线就会把最不能丢的流量也压掉。
2. **双向审计**：审计指标同时数过 firing（过吵）与欠 firing（该报未报=漏报）。沉默侧失稳没有自发信号——被静音的对象不会投诉，必须靠显式开变量才能观测（「可观察变量限制」行）。

与速查表的关系：「金·超稳定系统」行（修复机制自身失效=静默失稳）在阻尼规则上的具体化——抑制器是新的失稳源，且其失稳方向恒为沉默，故审计必须双向。

## 判例节三：门可执行性四判据（出卡/等待前先问这张卡能不能被执行）——2026-11-22 增 v1.4.0

> 来源：OpenExecutive 增量调研必吸收 M3，上游锚 `orchestrator/levels.py:350-377`（TURN_OWN 不可挂卡集合）、`orchestrator/take_the_lead.py:706`（_reach_addresses）、`:1383`（says 语义载荷）、`:987`（_rule_hit 理由引用触发值）；#953@7025cb7f、#936@c74829be、#947@b03d14d6、#957@db1ea17d；报告 `~/.hermes/shared/research/openexec-delta-20261122/REPORT.md` §5.2 / §7 M3（2026-11-22 调研 <card-id>）。
> 上游动机：Approve 在无人说话的 tap 上必然被拒——「能出卡」不等于「卡能被执行」。出卡前先过四判据，判据不过的门根本不该出。

1. **只由说话者本人能做的步骤，永不出卡**。tap（点按钮）无人说话，批准它必然失败——上游把 keep_figure / remember_fact / answer_card 等并入 TURN_OWN 集合，held 时直接告知该回合、不产卡（上游注释原文：「a tap carries it out with nobody speaking, so an Approve card for it could only fail」）。本侧映射：只有提问者/说话者本人能做的动作（确认本人意图、以本人身份执行的操作），不出成待批卡或 kanban_block 待人决定——出了也没人能批，属死卡。
2. **空触达不算触达**。触达谁只由 share/send 的收件参数决定；正文里出现的邮箱/地址不算——网站文案里的联系行曾把公司内部文档误判成「对外发送」。本侧映射：判「已通知/已触达」只看发送参数与送达回执，不看正文是否提到某人。
3. **只读「能花、能签、能决定人」的语义载荷**。金额、合同、人事类规则只读载荷里真正能花钱/签字/决定人的那部分——发给团队内部的日历/任务写「$100 Starter」不触发 500 美元等待规则。本侧映射：安全/金额/权限规则的触发判定读动作的实际效力面，不读文本字面命中。
4. **等待理由必须引用触发值**。上游把「超限的最大金额」写进等待理由原文（「it says $1,284.50, and your rule about amounts of $500 or more says to wait」）。本侧缺口实证：block 卡理由常写「需要人决定」而不引用触发值——修正为理由必须点名触发它的那个值/事件/阈值（「X=1,284.50 超过 500 阈值，规则要求等待」），让人一眼能核对该不该等。

与判例节一的关系：节一管「裁决权只许一处」，本节管「这一处出的卡/等待的理由本身可执行、可核对」。四判据是出卡侧的质量门：不可执行的卡、无触发值的等待理由，都是门的假动作。

## 判例节四：理由分级与回合级未检跟踪——2026-11-29 增 v1.5.0

来源：OpenExecutive `orchestrator/levels.py`（#982@7c504ec1；:101、:226-273、:343-358），是唯一裁决点教义在本窗口的三件增量。

1. **中间信任档只对显式白名单里的理由等待**（BALANCED_WAITS frozenset，:101）：白名单之外的理由，在中间档放行、在严格档等待。等待面从「隐式枚举」变成代码里的一张清单。
2. **多个理由命中同一步骤，取等待面更宽的**（`stronger()`，:343-358）：处处等待的理由（陌生人、非属主、只读）大于白名单理由，大于其余。带白名单理由的步骤，不会因为同时带另一个理由而在中间档放行。
3. **回合级「先问后读」跟踪**（mark_round／end_round，:226-273）：记录上一轮遗留的未检邮件，以及本轮步骤是否在邮件被读之前提出；end_round 每回合结束无条件调用，失败或中止的回合也收尾。

本侧落点：kanban 阻塞理由常多因并存，当前没有取宽规则。`team/shared/decision-tiers.yaml` 是分层的单一事实源，按文件头的 change_rule 只能由 platform 域以提案修改——本条只记判例，不动 yaml。

## 判例节五：唯一裁决点的执行判据六条——2026-12-03 增 v1.6.0

> 来源：OpenExecutive `orchestrator/levels.py:94-97,350-366,852-923`、`orchestrator/executive.py:3485-3499`、`workflows/python_job.py:42-48,852-889`、`orchestrator/take_the_lead.py:3863-3926,5044-5084`（#1136@01378dca、#1139@e5252171、#1146@65f0277a、#1148@38b9b43a；delta 报告 `~/.hermes/shared/research/openexec-delta-20261203/REPORT.md` 必吸收 M3''，<card-id> 接手吸收）。
> 节一管「裁决权只许一处」、节三管「出的卡可执行」；本节补裁决点落地的六条执行判据——裁决模块内部怎么做，门的整体行为才可推理。

1. **出站即外达，经同一道门**。任何出站动作（发消息、分享、外发）一律视为触达外界，走同一道裁决门；不存在「内部格式所以不用过门」的旁路。
2. **服务端给挂起输入盖章**。挂起的输入由服务端盖章确认，模型自行书写的身份字段（谁说的、替谁执行）不采信——盖章字段覆盖模型写的同名字段。
3. **门只拦可执行的步骤**。无效输入（格式错、参数缺）不进裁决门，在回合内报错让模型当场改；门拦的是能实际执行的步骤，不拦废步骤。
4. **同秩并列择其能说明原因者**。两个理由等待面同秩并列时，取能说明「为什么等」的那个（上游 JOB_SITES 并列例外，levels.py:350-366）。已同步为 `decision-tiers.yaml` reason_strength_ordering 的并列注记（顶层 v1.3）。
5. **只收紧的操作免审**。只把等待面收窄的操作（取消等待、降档）免审放行，但仍受读污染约束——收紧动作不产生新的出站面。
6. **卡上说的就是点按所做的**。卡片描述与点按的实际执行一致，执行路径携带「谁的步骤」（提问者身份）与隐私标记。判例节三判据 1 的反向例：产物会到达他人的步骤应当出卡，出卡时带全身份与隐私标记。

## 不可迁移边界（防过度映射）

钱书: 传递函数/频域、HJB 求解、Lyapunov 精确证明、卡尔曼滤波直套。
金书: 突变理论数学（只用定性结论）、中医藏象模型、超稳定社会史论、信息量 bit 计量（用可判定性替代）。

## 使用规则

1. 设计类决策（新 watchdog/验收门/派工制度）落稿前，过一遍速查表相关行，finding 写入设计文档的「控制论自检」段。
2. 复盘类（同类失败 ≥2 次）先查「有记忆的控制」与「自繁殖」两行再归因。
3. 引用原著结论时回 concept-extraction.md 取页锚，不在本 skill 内造锚。
