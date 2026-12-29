---
name: long-session-hygiene
description: "Use when 长会话/goal-mode 卡/多轮任务的稳定性与指令遵循保障：状态外置落盘纪律、压缩后恢复、输出上限截断续跑、HIGH_RISK 会话收卡加严。"
version: 1.2.1
tags: [long-session, context-compression, discipline, kanban-acceptance]
metadata:
  hermes:
    unattended: confirm
---

# 长会话状态外置纪律（long-session-hygiene）

**核心原则：不信任上下文的持久性。** Hermes 内置压缩器是有损摘要（中段压到 20%，`summary_target_ratio=0.20`），多次压缩损失复合，指令约束与验收标准最先被丢。长任务的关键状态一律落盘，压缩后靠 re-read 文件恢复，不靠摘要记忆。

## When to Use

- kanban goal-mode 卡、预估 ≥40 轮的长任务
- 任何已知会经历上下文压缩的多轮会话
- 收卡验收：判断会话是否退化高风险

## 纪律（worker 侧）

1. **骨架先落盘**：任务开始前 10 个工具调用内，把「目标 / 约束 / 验收清单」写入 workspace 的 `task-state.md`。此后边做边写，不攒到最后。
2. **阶段推进即追加**：每完成一个阶段，向 `task-state.md` 追加「当前状态 + 关键产物路径 + 下一步」。
3. **压缩后恢复靠文件**：察觉上下文被压缩（或不确定早期细节）时，第一步 re-read `task-state.md` 与关键产物文件，禁止凭记忆继续。
4. **主动引导压缩**：会话变长时主动 `/compress <当前阶段目标>`，focus topic 写当前阶段——不等自动压缩随机丢。
5. **拆卡优先于加预算**：预估超 60 轮的任务应拆成 2-3 张依赖卡，而非堆轮次。

## 输出上限截断续跑语义（worker 一轮被截断如何续）——2026-11-22 增 v1.1.0

> 来源：OpenExecutive 增量调研必吸收 M1，上游锚 `orchestrator/reading.py:58-98`（CUT_OFF_RESULT / CUT_OFF_NOTE / MAX_EMPTY_CUT_ROUNDS、says_something 压缩比判空转）、#914@13d08e53；报告 `~/.hermes/shared/research/openexec-delta-20261122/REPORT.md` §5.1/§7 M1（2026-11-22 调研 <card-id>）。
> v1.0.0 只讲状态外置与压缩恢复，无「worker 一轮输出被截断如何续」。上游语义：输出上限截断不结束回合，是续跑信号不是失败信号。

截断轮按四条规则应对：

1. **截断在工具调用中途 → 该调用不执行，改短重写**。被截断的那次调用视为未发生（不重放、不补发），下一轮把参数改短或拆成小步重写——禁止原样重发同样超长的调用再被截一次。
2. **截断在文本中途 → 从断点续写，不重复**。续写从上一轮的断点直接接下去，已写内容一字不重复；续接处不加段落断行（不空行、不开新段头），保持同段连续。
3. **空转截断连续 3 次才结束**。只有「什么都没写出」的空转截断计入上限（3 次）；已写出内容的截断不计入——长任务被截多次属正常，不因截断次数误判为死循环而放弃。
4. **截断轮的实时标签改「分段写」**。向用户/看板汇报当前轮状态时，标签写「分段写」，不写「重试」或「失败」——语义是分批产出，不是出错重来。

与既有节的关系：本节管「单轮输出超限」的续跑；「同一调用同样结果 ≥4 次判死循环」归 `goal-card-budget-recovery`（上游同构，不重复吸收）；压缩后的恢复仍按下文「新鲜会话读序」执行。

## 长作业重启后逐会话截断告示（2026-12-03 增 v1.2.0）

> 来源：OpenExecutive #1141@d6133cdb（长作业后台化，重启后逐 chat 留截断告示；delta 报告 `openexec-delta-20261203/REPORT.md` §6.3 第 2 件）。与上文「截断续跑语义」分工：那节管单轮输出超限的续跑（worker 自己的轮），本节管宿主/网关重启把长作业拦腰切断后的告知义务；崩溃回合的失败落盘与在途对账归 `kanban-crash-recovery`。

规则：长作业（后台跑批/夜间 loop/无人值守回合）被宿主或网关重启切断时，恢复方必须**逐会话**补截断告示——写明哪个会话的哪个作业断在哪个进度点，不静默续跑、不把切断伪装成正常结束；告示在该会话恢复可见的第一轮呈现给请求者。

## 收卡加严（orchestrator/验收方侧）

- **HIGH_RISK 判定**：单会话压缩 ≥3 次 = 退化高风险。查询工具：`~/.hermes/bin/compression-report.py --recent 20`（T3a 产物；若未交付，用 state.db `parent_session_id` 链手工回溯）。
- HIGH_RISK 卡收卡时：worker 自述不作数，按 `worker-completion-independence-verification` 逐项机械复核验收清单；重点核对早期约束是否仍被遵守（退化最先表现为遗忘早期约束）。
- goal-mode 卡建卡时 body 必须含「迭代预算分配」（调查 ≤X 轮 / 收尾 ≥Y 轮）与「编号收尾清单」——见 `goal-card-budget-recovery` 的预防节。

## 落地命令

```bash
# 查最近 20 个会话压缩排行（HIGH_RISK = ≥3 次）
python3 ~/.hermes/bin/compression-report.py --recent 20

# 查单会话压缩链
python3 ~/.hermes/bin/compression-report.py <session_id>

# 无脚本时的手工回退（只读）
sqlite3 file:$HOME/.hermes/state.db?immutable=1 \
  "SELECT id, parent_session_id FROM sessions ORDER BY started_at DESC LIMIT 10"
```

## Restartable Session Boundaries 两小节（agent-skills A3 融合 2026-10-19）

> 来源：anthropics/agent-skills `context-engineering/SKILL.md:123-137`（v0.6.13）。上游主张：新会话安全的重启点是「完成任务边界」而非任意 token 数；离开前持久化 5 项，新鲜会话按固定顺序读。与上面「状态外置落盘」互补：落盘管**写什么**，本节管**恢复时怎么读、批准能不能沿用**。

### ① 批准推断禁令

**不从先前对话推断用户已批准，除非持久工件记录了它。** 持久工件 = kanban 卡 body（frozen 验收标准）、经确认的规则文件、用户显式消息留痕。会话记忆里的「用户上次好像同意了」不构成批准——压缩有损，且批准绑定的是当时的上下文，不是当前的卡。

- 合法批准来源：卡 body 明文验收标准 / comment 中用户显式回复 / 规则文件明文授权。
- 灰区（「上次说了随便你」）→ 当作未批准，走 `kanban_block(kind="needs_input")` 问一次。
- 与 steps_fingerprint（dynamic-workflow-protocol.md §六-2）同族：暂停期改动不透明 = 偷换；批准不落盘 = 推断。两道都过才算恢复合法。

### ② 新鲜会话读序（固定顺序，不跳步）

新会话/压缩后恢复/跨 run 接卡，按此顺序读，读完再动手：

1. **规则**：SOUL 注入的强制规则 + `_shared/` 相关节选
2. **spec**：卡 body 全文（验收标准逐条）+ 上游 handoff
3. **计划**：workspace 的 plan.md / task-state.md
4. **任务状态**：kanban_show 的 comments/events（历史尝试、留痕假设）
5. **git status**：工作区真实状态——以文件系统为准，不以摘要记忆为准

任何一步缺失（如 task-state.md 不存在）→ 先补齐该层再继续；早期约束被遗忘是退化第一症状（见上「收卡加严」）。

## Related

- `context-degradation-ops` — 运行时机制速查（压缩器源码事实、决策顺序）
- `goal-card-budget-recovery` — 迭代预算耗尽的恢复包与预防（骨架落盘先例来源）；其「flag 不杀在途收尾、杀点只在派发口」门哲学（v1.1.0，AgentTeams Guardrails 融合）与本 skill 批准推断禁令同族
- `worker-completion-independence-verification` — 收卡独立核验手法
