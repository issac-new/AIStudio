---
name: claim-check
description: "汇报语真实性自查：收卡前对照「完成声明动词 × 本 run 工具调用记录」，flag 无对应写操作的完成声明。四层漏斗（词法预筛→机械对照→逐字复验→单轮 nudge），fail-open 不阻塞交付。用于 worker kanban_complete 前 self-check 与 orchestrator 收卡抽查。"
version: 1.3.0
metadata:
  hermes:
    unattended: ok
    tags: [verification, honesty, kanban, completion-check, openexec-fusion-20261018]
    related_skills: [kanban-worker, worker-completion-independence-verification, mutate-test-acceptance]
---

# 汇报语真实性自查（claim check）

> 来源：openexec（OpenExecutive，org 现为 ForeactLabs）#487 claim_check 机制，上游源码 `openexec-src/packages/core/openexecutive/orchestrator/claim_check.py`（初版 :1-212；2026-11-17 已是 305 行版，v0.7.5+HEAD=223fd38d）
>（本地全文：/Volumes/YOURVOLUME/lab/hermes-docker-sandbox/workspace/research/openexec-delta-20261018/ 下同路径；11-17 快照 /Users/YOURNAME/.hermes/shared/research/openexec-delta-20261117/src/ 下同路径；调研报告 §四 N1/P1）。
> 落地：2026-10-19 <card-id>，四层漏斗语义复述（非粘贴）；2026-11-17 <card-id> 证据面三扩展+锚刷新（v1.1.0）；2026-11-22 <card-id> 类型匹配第 4 层+时间表词族（v1.2.0）。

## 解决什么问题

worker 汇报「已修复」「测试通过了」「文件已写入」，但本 run 实际没有对应写操作。环境终态判定（G6/产物验收）能拦住产物缺失，拦不住无验收痕迹的纯声明——「测试过了」但没跑过，不留任何可核对的东西。claim-check 在收卡前把回复原文与工具调用记录做一次机械对照。

## 定位与 G6 的互补关系

- **G6（环境终态判定）**：管环境终态——产物在不在、测试绿不绿。
- **claim-check（本 skill）**：管汇报语对照——回复里说做了的事，操作记录里有没有。
- 互补不重叠：G6 拦得住产物缺失，拦不住对话中的「说做了其实没做」。

## 四层漏斗（语义复述自上游 claim_check.py）

1. **词法预筛**（上游 CLAIM_RE :35-42）：回复中出现完成声明动词才进入下一层。词表（中英）：
   - 英文：done / did it / removed / deleted / dropped / closed / cancelled / marked / updated / changed / saved / noted / added / set up / scheduled / booked / sent / moved / archived / cleared / fixed / taken care of / handled / treated as / I've / I'll remind / won't show / no longer / going forward
   - 中文：已修复 / 已删除 / 已新增 / 已写入 / 已保存 / 已通过 / 已验证 / 已归档 / 测试通过 / 全绿 / 搞定 / 处理完毕
   - 时间表词族（2026-11-22 增 v1.2.0，上游 CLAIM_RE 扩词族）：every / each minute / hourly / daily / weekly / keep an eye / watching——含这些词的声明按下方「类型匹配」节加严：先问证据是否同类，再问证据是否存在
   - 纯陈述回复（「数字如下…」）无命中 → 直接放过，零成本。
2. **机械对照**（替代上游 ROUTING_MODEL 小模型裁决层，旧锚 `:52-69` 已随 305 行版刷新为 `claim_check.py:148-200` 语义锚——见下「证据面三扩展」节）：逐条完成声明 × 本 run 工具调用记录——声明的变更必须有对应的**写操作**：terminal 命令实际执行且退出码可查 / write_file、patch 落盘 / 测试命令跑过。
   - **与上游的差异（须注明）**：上游用 ROUTING_MODEL 小模型做语义判定（本侧无该基础设施），本侧改为确定性规则「完成声明动词 × 工具调用记录无对应写操作 → flag」，是等效表达的降级实现。
   - 上游豁免项同样适用，不 flag：早前轮次或他人已完成的变更；纯提问/提议（「要我删掉吗？」）；建议；对问题的直接回答；明确说做不到；承诺改变说话/写作方式（无需工具）。
   - 上游「失败或被拒的调用不支撑声明」同样适用：命令非零退出后未修复 ≠ 已修复。
3. **逐字复验**（上游 accept_claim :127-137）：被 flag 的声明句必须逐字出现在回复原文（空白/大小写/弯引号差异容忍）。flag 的是回复里真实写了的话，不是检查者脑补的意图。
4. **单轮 nudge**（上游 nudge() :177-184）：flag 命中后给一次提醒——「现在用工具做，或明说做不到」。每轮一次防循环。

## 证据面三扩展（2026-11-17 增 v1.1.0，上游 #866@96c2ddd9）

> 上游锚: ForeactLabs/OpenExecutive `orchestrator/claim_check.py:50-51`（预算常量）、`:83-84`（WHEN_* 时间定界常量）、`:148-200`（_reads/_fit/render_calls 证据面渲染）; HEAD=223fd38d（2026-11-17 调研 <card-id>，报告 §6 N3）。

上游把「对照用什么证据」做成三层显式机制，机械对照层同构吸收:

1. **全调用预算制**（CALLS_BUDGET_CHARS=16000 / CALL_MIN_CHARS=160 / CALL_RESULT_CHARS=400 / CALL_INPUT_CHARS=600）: 每个调用都进对照面，**绝不只留最后几条**——回合早期的写操作同样支撑「我保存了」的声明。超长回合**每行截短**（每行分摊宽度=预算÷行数，下限 160 字符）而不是丢早段调用; 仅当行数超「预算÷下限」才进入丢行程序。
2. **_reads 读写区分**: 工具名以读动词开头（与门侧 connected tools 同一判定 mcp_tool_acts）= 只读，不支撑写声明; 其余调用「可能改了什么」**优先全保**。丢行顺序: 先丢只读（从中段往外丢、保头尾），写调用装不下才丢中段写，且必须插一行「…N more calls left out」如实登记省略——省略不可静默。
3. **when 时间定界**: 判定面显式声明变更发生在何时——`this reply`（本轮）才由本轮调用记录裁决; `before this reply`（早前消息/今天早些/昨天）属另一回合，本轮调用**既不能支撑也不能证伪** → 不判 unbacked。注意: 时间在宾语里的（「昨天通话的笔记」）不算时间定界。

本侧执行口径: 第 2 层机械对照的证据面 = 本 run 工具调用记录**全量不截尾**; 对照时写操作（write_file/patch/exit 0 的命令）优先保留、读操作不支撑完成声明; 对「早前轮次已做」的声明不由本轮记录裁决——原第 2 层豁免项①自此升格为显式的时间定界规则。

## 类型匹配：证据与声明同类才算支撑（第 4 层扩展，2026-11-22 增 v1.2.0）

> 上游锚: ForeactLabs/OpenExecutive `orchestrator/claim_check.py:36-50`（CLAIM_RE 扩入时间表词族）、`:73-95`（_SYSTEM 新增规则段，原文「A call backs only the kind of thing it made」）；#943@ea6f002b、#946@00664501；报告 `~/.hermes/shared/research/openexec-delta-20261122/REPORT.md` §6 N3 / §7 M2（2026-11-22 调研 <card-id>）。

上游把「声明须由同类调用支撑」写成显式规则：**一次调用只支撑它制造的那一类事**。本侧在机械对照（第 2 层）之上加一道类型比对——证据的类型必须与声明的类型同类，异类证据不支撑：

- **一次性的 follow-up 调用不支撑「每周自动」**——声明是重复节奏，证据是单次动作，类型不匹配；凡声称重复（每周/每天/每小时）须有按该节奏保存且**已开启**的工作流/定时任务调用支撑。
- **只写了草稿、或工作流未开启的调用，不支撑「会发出」**——「发出」的证据须是已发送/已开启的调用，草稿级不算。
- **记忆里存的 fact 不支撑「我在盯着」**——记忆是静态记录，盯守须有真的设置盯守（watch/monitor 类）的调用支撑；watch 类调用也只到「已建议」级别，不足以支撑「已生效」。
- **时间表词族进声明识别面**：every / each minute / hourly / daily / weekly、keep an eye、watching（已并入上方词法预筛词表）——含这些词的声明先做类型判定再做存在判定。

执行口径: 第 2 层机械对照命中后追加一步类型判定——声明里的承诺类型（重复 / 发出 / 盯守 / 生效）× 支撑调用的实际类型，异类即 flag，即便调用真实存在。与既有规则叠加不互斥：时间定界（`before this reply` 不由本轮裁决）仍在前，类型匹配在其后。

## fail-open 边界

与上游一致（unbacked_claim Never raises，现为 `claim_check.py:248-262`；旧锚 :171-173 随 305 行版刷新）：检查本身失败、记录缺失、无法对照 → 放行，不因检查挂掉阻塞交付。claim-check 是防虚报增效层，不是交付闸门。

## 何时用

- worker `kanban_complete` 前 self-check：summary/metadata 里的完成声明逐条对照。
- orchestrator 收卡抽查：对 worker handoff 的关键声明抽查 1-2 条。
- review 打回争议时：对「说做了」的声明做对照取证。

## 不适用

- 纯调研类汇报（无写操作声明）。
- 需要语义级判定的场景（本侧无 ROUTING_MODEL 层，见第 2 层差异说明，只能机械对照）。

## 执行口径

1. 取本 run 回复原文（kanban_comment / kanban_complete 的 summary+metadata）。
2. 词法预筛：按上方词表 grep 完成声明动词。
3. 机械对照：每个命中的声明找到对应写操作证据（命令+退出码 / 文件路径+修改时间）。
4. 逐字复验：flag 的声明回查原文确实存在。
5. 有 flag → 单轮 nudge：现在补做（并留操作记录）或明说做不到，再重新收卡；无 flag → 正常收卡。

## 第 5 层：消息动词族与「挂卡不等于已发出」（2026-11-29 增 v1.3.0，上游 #964@9bb7b4f7）

1. **消息动词族进识别面**（claim_check.py:37-56 @ main）：messaged／emailed／texted／pinged／dm'd／told／let X know／reached out／wrote to|back／replied／forwarded／notified／invited／shared／posted／followed up／nudged，加「I (just|already|also|went ahead and) …」句式，都算完成声明，进入机械对照。
2. **发消息、发邮件、发文本、告诉某人是变更**（:78-88）：只有真正发给那个人的调用才支撑「我给她发了消息」。**挂卡只支撑「在等你的 OK」，从不支撑已发出**——与第 4 层「草稿不等于发出」是同一条纪律，对象换成挂起的卡。
3. **催办三分支**（nudge()，:294-310）：已经挂了卡的不重做，只说在等 OK；人要现在发，就现在做或明说做不到；人没要求，只提议（「要发给她吗？」），不替人按下发送。

## 第 6 层：通话声明、既往工作声明与重试回查封顶（2026-12-06 增 v1.4.0，上游 #1200@76f2c8f7）

> 上游锚: ForeactLabs/OpenExecutive `orchestrator/claim_check.py:64-69`（CLAIM_RE 扩入通话词族）、`:88-90`（`MAX_CHECKS = 2` 及其注释）、`orchestrator/executive.py:3229`（重试回查门）；报告 aistudio-delta-evidence-20261206/openexec/REPORT.md §3 C4。

1. **通话/会话类措辞是 claim 词，需一条真实接通的通话佐证**：「我给 Pat 打了电话」「Sam 在电话里跟我说的」「Pat 确认了周六」按完成声明进机械对照；佐证须是一条**接通到本人且结果如此显示**的通话调用——挂起待批的通话卡只支撑「在等 OK」，从不支撑「已确认/已谈妥」。
2. **既往工作声明除非本回合证据显示为转述，否则计 claim**：两类「本回合之前已做好」的话仍可核查——「早已设好/每周五都会收到」类定时安排，与「我打电话时对方确认了」类通话转述；本轮调用记录里有同形条目（日期与频次一致）或人自己的消息说过已做，才算转述豁免；其余早期工作（「我昨天给 Sam 发了消息」）本轮记录看不见，不判 unbacked。
3. **重试回查 MAX_CHECKS=2 封顶**：被判含无支撑声明的回复可再取一轮补做或明说做不到，重试答复再查一次；回查总量以 `MAX_CHECKS = 2` 封顶（首答一次＋重试一次，上游注释：so a retry that repeats the claim is caught once more），防「声明—重试」循环空转。

## 第 7 层：待审批结果的行首强制标记与「说做又说等」（2026-12-11 增 v1.5.0，上游 #1248@fa66d915、#1237@431cb013）

> 上游锚: ForeactLabs/OpenExecutive `orchestrator/claim_check.py` 新增 `_waits`（~:267，判 `status=="waiting_for_approval"`）与 `render_calls` 标记（~:288）；报告 aistudio-delta-evidence-20261211/openexec/REPORT.md §5 第 1 条。

1. **待审批调用的结果行首强制标 `NOT DONE, waiting on a card:`**：调用状态是 `waiting_for_approval` 的，其结果行开头强制加未完成标记，防长结果把「未完成」挤出截断窗——标记在行首，截断只截后面。
2. **又说做了又说在等＝仍按虚报处理**：「Done. 40 rows written, it's waiting on your tap」这类先报完成又挂在等确认的表述，完成声明部分照样进机械对照，不因后半句承认未完成而豁免。
3. **负声明条款并入**（#1237）：「我没需要取消什么」这类否定式自我声明也计 claim——说没做过某事同样需要证据支撑，否则按无支撑声明处理。

## 与既有机制的关系

- **G6 环境终态判定**：互补关系见上；接线总述在 `_shared/03-evolution-memory/output-contract.md` §2.9。
- **worker-completion-independence-verification**：那个管收卡侧（验收 worker 自述时独立核验），本 skill 管交卡侧（worker 自查汇报语）。
- **mutate-test-acceptance / code-review §2.1e 单探针**：测试质量侧；本 skill 汇报真实性侧。

## 变更历史

| 版本 | 日期 | 变更内容 |
|---|---|---|
| 1 | 2026-10-19 | 初版（openexec claim_check #487 四层漏斗语义复述落地，<card-id>） |
| 1.1.0 | 2026-11-17 | 证据面三扩展（全调用预算制/_reads 读写区分/when 时间定界，上游 #866@96c2ddd9）+ 旧锚 :52-69 刷新为 :148-200；吸收卡 <card-id> |
| 1.2.0 | 2026-11-22 | 类型匹配第 4 层（异类证据不支撑：单次≠每周/草稿≠发出/记忆≠盯守/watch 只到已建议级）+ 词法预筛补时间表词族（every/each minute/hourly/daily/weekly/keep an eye/watching，上游 #943@ea6f002b、#946@00664501）；吸收卡 <card-id> |
| 1.3.0 | 2026-11-29 | 第 5 层：消息动词族进识别面＋挂卡只支撑「在等 OK」＋催办三分支（上游 #964@9bb7b4f7，claim_check.py:37-56/:78-88/:294-310 @ main） |
| 1.4.0 | 2026-12-06 | 第 6 层三判：通话/会话声明需接通佐证＋既往工作声明需本回合证据（转述豁免）＋重试回查 MAX_CHECKS=2 封顶（上游 #1200@76f2c8f7，claim_check.py:64-69/:88-90、executive.py:3229 @ main） |
| 1.5.0 | 2026-12-11 | 第 7 层：待审批结果行首强制标记（`_waits` 判 waiting_for_approval，防截断窗挤出「未完成」）＋「说做又说在等＝仍按虚报」＋负声明条款并入（上游 #1248@fa66d915、#1237@431cb013，claim_check.py `_waits` ~:267、`render_calls` ~:288 @ main） |
