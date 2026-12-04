---
name: goal-card-budget-recovery
description: "Use when a goal-mode kanban card dies on iteration budget."
version: 1.0.0
metadata:
  hermes:
    tags: [kanban, goal-mode, iteration-budget, recovery, re-dispatch]
    related_skills: [kanban-orchestrator, kanban-crash-recovery, research-subagent-orchestration, deep-research-workflow]
---

# Goal 卡迭代预算耗尽：恢复包与预防

## 触发条件

- kanban 卡超时通知（文案可能是 `timed_out (max_runtime=0s)`——这是展示误报）
- `task_runs.error` 实际为 `Iteration budget exhausted (90/90)`
- 重试已由 dispatcher 自动派发，需要决定如何让重试不重蹈覆辙

## 恢复包注入（dispatcher 重试前/后立即做）

1. **盘点已落盘工件（先于一切）**：
   - 调研卡：`task_events` 表 `kind=heartbeat` 的 `payload.note` —— worker 每次的结构性发现都在这里（分类体系、ID 规律、方法验证）
   - 修复/根治卡：工作区 `ls`、源码树 `git diff --stat`、patches 目录新文件、取证/探针脚本目录
   - 双保险：超时前最后几分钟的写入往往成功（postmortem 在超时前 2 分钟落盘的判例）
2. **恢复包写成文件**（`recovery-context.md` 落盘工作区），内容=回收的结构性成果
3. **`kanban_comment` 注入重试卡**（board 参数必须显式传），三段式：
   - 「勿重复 X」——点名已完成的阶段（定位/采集/根因分析），禁止重做
   - 已落盘工件清单——**绝对路径逐条列出**。重试 run 在自己的新卡工作区起跑，会先在卡工作区相对路径里找产物，找不到就从头重做；comment 要写明「卡工作区是空的，产物在 <绝对路径>」双保险
   - **编号收尾清单**——每项一轮以内的可执行动作（跑测试 → 导出 patch → 贴回归证据 → complete）
4. **效果基线**：照此办理的重试，一例 27 分钟完成且产出超验收线 75%，一例把 90 轮的剩余工作压成纯收尾

## 预防（建卡时写进 body，优于事后恢复）

凡 frozen 验收同时要求「深度调查」和「书面交付物 + 回归验证」的 goal-mode 卡：

- body 里写明**迭代预算分配**：调查/采集 ≤X 轮，交付与收尾 ≥Y 轮（两例事故共性：定位阶段吃掉 90 轮大头，收尾轮空）
- body 里写**编号收尾清单**：跑测试 → 导出 patch → 贴回归证据 → complete——任何一次重试照单执行即是纯收尾
- **LOG 随做随写**：每完成一个工作单元立即写一行进 LOG（判定 + 证据锚），不是攒到最后成稿——骨架只保证结构，增量 LOG 才让重试从续作点接力、超时零进度损失。调研/核验类卡把「LOG 增量落盘」写成 body 硬约束（前 10 个工具调用内先建文件，此后每单元追加一行）

## 判定真因

`max_runtime=0s` 是展示 bug。真因查询：
```sql
SELECT outcome, error FROM task_runs WHERE task_id='<id>' ORDER BY started_at DESC LIMIT 1;
-- Iteration budget exhausted → 本 skill
-- API 挂起类 crash（run 等待模型响应数十分钟后 lease 刷新失败退出）→ 处置同本 skill：产物在盘 + comment 导航续作，dispatcher 自动重试即可，不必改任务逻辑
-- 真正 wall-clock 超时 → 缩 scope 或加预算，不是恢复包问题
```

## 确定性死循环判定（预算烧尽前/后判「在推进」还是「空转」，2026-11-16 银翼融合）

> 来源：公众号「银翼AI评测室」《Agent 评测底座技术拆解：Agent死循环与重复调用的判定算法》（mid 2247484647，全文存档 `~/.hermes/shared/research/20261116-wechat-delta/corpus/银翼AI评测室-2247484647-1.txt`）。纯确定性、零 LLM 裁判、单次检查 <1ms。

预算耗尽恢复时，先用三件套判别卡是真死锁还是慢推进，再选恢复动作：

1. **步骤签名哈希**：每轮取 (工具名 + 归一化入参 JSON)，剔除 timestamp/nonce 等动态字段后递归字典序排序，拼接算摘要；滑动窗口内同签名连续命中 ≥4 次 → 死循环（P2 无效动作率的运行时版）。
2. **三色 DFS 环检测**：节点=(工具名+入参哈希)，VISITING 态遇 Back-edge = 有向环铁证，截取栈内最小闭环——计数法抓不到的 A→B→C→A 长周期闭环能抓到。
3. **状态收敛矩阵 ΔP/ΔB/ΔE**：参数增量 ΔP × 业务收敛 ΔB × 环境噪声 ΔE 三维交叉——错误信息从「缺少 user_id」演变为「凭证不足」= 前向演进（合法自愈），**决不能拦截**；三零 = 空转，立即止损。

数据源现成：kanban 卡 update 留痕 / session events 的 tool 调用序列。恢复决策映射：真死锁 → 本 skill 恢复包；前向演进 → 加预算续跑，不是恢复包问题。真实代价锚点：4 个 LangChain Agent A2A 互问死循环 11 天烧 $47,000（无循环检测/无成本熔断/无人工检查点三条全缺，出处见同号《12 类故障》mid 2247484791）。

## 相关

- `kanban-orchestrator` — goal_mode 卡机制与双预算（goal_max_turns vs 迭代预算）
- `deep-research-workflow` §5 — 调研卡版死法细节
- `kanban-crash-recovery` — crash 写入已落盘场景的分级验收
