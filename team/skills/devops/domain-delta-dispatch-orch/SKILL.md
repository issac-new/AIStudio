---
name: domain-delta-dispatch-orch
version: 1.0.0
description: "Use when 增量调研上游是学术/产业前沿而非仓库 commit，需 delegate_task 扇出子代理时。"
tags: [research, dispatch, delegate-task, delta, domain-knowledge]
metadata:
  hermes:
    unattended: ok
---

# 域知识型增量调研扇出（orch 侧速查）

> **default 原件为准**：类级权威源 = `delegation-brief-format`（委派任务书格式正本）+ `delta-research-dispatch`（组件台账型 delta 正本）。本件只补两原件都未覆盖的机制；后续合并进正本后本件归档，勿双处维护。

## 与组件台账型 delta 的分工

- 上游 = 仓库 commit → `delta-research-dispatch`（compare API 流程）。
- 上游 = 学术/产业前沿（arXiv/厂商动态）→ 本件扇出流程。

## delegate_task tasks 形状（整批拒发坑）

tasks 每项只写 goal（+可选 context）。default 后端不收 `type` 等多余 shape 字段，多传即**整批拒发**（报错逐条列出被拒任务）——去掉多传字段**原样重发**即可，勿重构任务结构；报错正文即修复指引，读它再动手。

## 调研 goal 五件套（缺一即返工）

1. **基线排除清单**：上一轮已覆盖的方法/基准逐名点出 + 标注「已知勿重复深挖」+ 增量窗口（如 YYYY-MM→今）——无排除清单子代理会把基线重写一遍。
2. **增量任务编号列表**：按子域拆条，每条一句「查什么」。
3. **绝对落盘路径**：任务工作区内、目录先建；每路一个独立文件。
4. **证据等级要求**：每条结论带 arXiv ID/URL；查不到写「未查到」，禁编造。
5. **报告形状**：结论先行 + 行数下限 + 末尾「对本机 team 的改进建议清单」（哪些值得本机复现 + 所需数据集/算力）。

## 扇出纪律

- **用户的领域评估视角写进每个子代理的 context**——子代理只见自己的 context，视角只写在父卡等于没写（如「可落地性 = 数据集/baseline/算力需求」这类三轴评估视角）。
- 互不依赖的调研线一次扇出 3-4 路；等报告回流后再做差距分析与落点决策，不在扇出前预设结论。
- 基线排除清单里的方法名直接抄上一轮报告的小节名，防子代理换关键词重查同一主题。
- 报告回流后逐路 `test -f` 验落盘再采信自述（独立验收纪律同 worker-completion-independence-verification）。

## 子代理时长帽中断的续跑（先落盘后补齐）

- 叶子子代理会撞运行时长帽，N 路并行常在几乎同一时刻集体 `interrupted`（各跑数分钟、已有部分检索进展但未交付）——这不是失败，勿立即重派新子代理（丢掉已有上下文与线索）；先 `delegate_task(action='continue')` 逐路续跑，子代理恢复自己的对话接着干。
- 续跑指令强制「先落盘后补齐」：先把已验证条目写入目标 jsonl/md 并 flush，再继续搜索补齐——任何时刻被再次中断，盘上都应有已验证产物可接续；同时按故障收窄工具面（浏览器工具报错时在续跑指令里明示只用 web_search+web_extract）。
- 中断归因先读 batch 回执的 partial output 与 api_calls：有实质轮次与线索的 continue 续跑，零轮次或纯环境故障的才重派。


## 限流环境下的大批量扇出铁律（2026-11-11 AIEDA 四路扇出实战判例）

- **同账户 N 路并行 + 主会话 = 写作期必撞限流**：N≥3 路子代理同时进入「写长报告」阶段会集中触发 429/长流中断，全部死在最后一步而检索语料完整。改**串行分波**：每波 ≤2 路，波间等回执。
- **分块写盘纪律（已验证根治断流）**：写手任务书强制「单次生成 ≤80 行、每块立即 append 落盘、块间 wc -l 确认」——补写 4 份 300+ 行报告零失败；一次性生成 300-500 行的写法在同一 provider 上连死 5 次。
- **崩溃恢复优先蒸馏而非重派**：转录日志会截断工具结果（仅标题+URL 开头存活），先跑正则蒸馏 result 行到 raw-*.json 再派「线索+共享语料」写手；写手补查额度 ≤8 次且结果先落盘 gap-fill-*.json 再写报告（防二次崩溃丢料）。
- **补查产物跨路复用**：gap-fill-*.json 给相邻写手复用，省检索额度。
- **验收用 grep/wc 实况，不用 tail 展示**：并发期终端显示可能合并旧输出造成误判（判例：误判 charter 重复追加，实况无重复）。
- **triage 卡会被 auto-decomposer 抢拆**：建 triage 卡后若同时走 delegate_task 扇出，decomposer 会重复拆卡派工。派发前先确认卡未被 decompose（kanban_show 看 parents/children）；已重复则 comment 喊停在跑卡 + 按拓扑序收口 todo 卡。
- **关上游卡前先给全部下游 todo 卡预埋 STOP 评论**：dispatcher 会在「父卡 done → 我 complete 子卡」的窗口内抢拾下游 todo 卡派工。预埋后 worker 开工首步 kanban_show 即见指令，一轮退出，重复执行损耗最小。在跑卡禁 force 关闭（依赖链自门控：叶子不关，后续 todo 不派工，无新增重复）。
- **漏 board 参数落错板 → 让跑不搬卡**：卡体/assignee/workspace 正确、目标板对 assignee 派工可用时，板位是卫生问题不是功能问题——杀掉重建浪费已起跑的 worker 会话，直接让跑并留痕标注板位偏差。仅当卡涉跨板 markings 校验时才必须纠正板位。
