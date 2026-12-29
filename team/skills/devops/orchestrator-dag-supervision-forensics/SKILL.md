---
name: orchestrator-dag-supervision-forensics
description: "Use when 监督在跑 kanban DAG：板库定位/update窗口取证/停机续接/dispatch输出解析"
version: 1.5.0
platforms: [macos]
metadata:
  hermes:
    unattended: ok
    tags: [orchestrator, kanban, supervision, forensics, update-window]
    related_skills: [orchestrator-proxy-closeout-orch, kanban-orchestrator, orchestrator-lessons, operational-status-reporting]
---

# 在跑 DAG 的监督取证（orchestrator profile 增量）

> 权威源声明：代收判定线与顺序门在 `orchestrator-proxy-closeout`(-orch)；
> 派工图纪律与 GE 系列在 default 的 `kanban-orchestrator`；进度汇报与 ETA 三档在
> `operational-status-reporting`。本件只存四条上述件没有的监督侧规则；冲突以原件为准。
> 本件存在的理由：本 profile 技能目录是共享池符号链接，存量技能对本会话只读。

## 适用判据

orchestrator 监督在跑的多卡 DAG 时发生下列任一情况：裸 sqlite 查卡无行、worker
死于工具层 import 类故障、用户中途要求停机保留现场、dispatch 输出解析失败。

## 1. 裸 sqlite 读卡：先解析 current 指向的板库

`cat ~/.hermes/kanban/current` 得板 slug，板库在
`~/.hermes/kanban/boards/<slug>/kanban.db`。查根库 `~/.hermes/kanban.db` 对板内卡
返回**空行不报错**——读起来像「从未被拾取」，实际 dispatcher 正常在跑。
卡 id 在板库查无行才查根库；两库都空才谈丢卡。写侧对偶纪律（kanban_* 调用
显式传 board=）归 default 的 kanban-orchestrator，此处不重复。

## 2. worker 死于 `No module named 'hermes_cli.<模块>'`：四步取证定瞬态/持久

模块是本地未跟踪 patch 文件时，hermes 更新流程重放 patch 期间存在缺失窗口，
worker 的 complete 落进窗口即整轮退出——活干完了，只差完成接口。四步只读
取证，判据是「窗口是否已闭合」：

1. `stat` 模块 mtime 对比故障报文时刻——**恢复时间晚于故障时刻 = 窗口已闭合**，
   该次不会重现；
2. `pgrep -f 'hermes.*update'` 看 update/恢复进程是否仍在跑；在跑先等它退出
   再动卡；
3. `git -C ~/.hermes/hermes-agent status -s -- <file>` 确认未跟踪——下次更新
   还会重放它，窗口可再现，代收不必等「永久修复」；
4. 用网关同一 python 实测 import——import 成功才可断言工具层已恢复。

四步全过 = 瞬态窗口已闭合：核验盘上产物齐全后代收（判定线照
proxy-closeout），metadata 写明「complete 撞更新重放窗口，四步取证复验恢复」。
任一步不过 = 持久故障：先修工具层让卡重试 complete，**不代收**——代收会把
「卡为什么死」从证据链里抹掉，下次撞同一窗口时无从比对。

## 3. `dispatch --json` 前导非 JSON 行：既绕也读

中断过的 update 之后，CLI 在 JSON 前打印网关重启/告警行，`json.load` 整流即炸
（Expecting value）。两点：
- **绕**：从首个 `{` 起截流解析（`sed -n '/^{/,$p'`）；前导行非瞬态（持续到
  下条 hermes 命令重启网关），同参重试不过；
- **读**：前导行本身是诊断信号——「checkout 有半写文件 / 网关被暂停」类告警
  能解释同期 worker 侧工具故障（如第 2 节的 import 窗口），读它不丢它。

## 4. 用户中途「停一下，保留现场」：冻结编排侧，不冻结在跑 worker

① 被点名卡的 worker block+留现场（备份、残稿、精确到节的进度自述）是正确
行为，收 block 通知不当故障处置；② orchestrator 同步冻结自己——不派新卡、
不解锁、不做下游规划，其余在跑卡按用户裁决自然跑完，勿顺手连带处置；
③ 汇报前只读核实现场（残稿行数 / 备份在位 / 写到哪一节截断），区分盘上
实测与 worker 自述；④ 给「续写完成 / 废弃重写 / 调整方向」三类选项等裁决；
⑤ 裁决=续写时 **comment 必须写死精确接续点**——从哪节哪个截断处接、参数
口径、剩余步骤顺序——然后再 unblock。只评论「继续」不给接续点，重派
worker 会从头重写而非续写，等于废弃已保留的现场。

## 5. 多卡波次监视器：scratch 轮询脚本 + 后台心跳（用户令「定时汇报进度」时）

1. 在会话 scratch 写轮询脚本：固定监视卡号表 → 每 N 分钟（5 分钟实测合适）直读板库 `tasks.status` 与上次快照 diff，状态变化行+定时摘要打到 stdout；脚本自身不退出——用 terminal `background=true, notify=true` 拉起，心跳事件就是播报触发器。
2. 每跳顺序：先 sqlite 直读核出新完卡 → 独立复验（自测重跑、生产指纹）→ 才发进度播报；零变化跳一行带过，不编造进展。
3. 中途新开的卡（修复卡/补漏卡）不在脚本卡号表里——每跳另查板库全量 running/done 集，别只盯建监视器时的旧表；监视器是播报辅助不是事实源，事实源永远是板库直读。
4. 总账收口后 kill 监视器进程，不留孤儿轮询。
5. 串行波次链（升级三波这类「上一波回归全绿才许下一波开工」）用同板 `parents` 表达：波 2 parents=[波 1]、波 3 parents=[波 2]，波间验收门写进各波卡 body（frozen 验收项 + 「回归不过即 block 不硬切」红线）——dispatcher 自动放行下一波，禁止用人工盯守时序代替 parents 门。
6. 长链监视器加停滞告警：running 卡心跳距今 >15 分钟即打 ALERT 退出（长链上假活/秒死要人介入），别只等 done 事件——`sqlite3 <板库> "SELECT status, last_heartbeat_at FROM tasks WHERE id='...'"` 一查即得。
7. 监视集合只收在跑卡：已知停驻卡（blocked 等用户裁决、needs_input 等处置）是预期态不是告警条件——把「非 running 即异常」当判据，监视器会在每个轮询周期误报退出。建脚本时先写明预期态集合（哪张卡该停在哪、为什么），告警判据改成「偏离预期态」；链上按计划停驻的卡（如等磁盘写锁解除）留在背景，不进监视表。
8. 终止判定先于告警判定，且哨兵值不得撞真实阈值：「全 done→收口退出」检查放循环体最前；
   「无 running 卡」用 status 集合直接判（COUNT running=0），禁止用心跳差聚合加魔数哨兵
   （COALESCE 兑底值会与停滞阈值相撞，恰在链收口、无卡在跑那一刻触发假 ALERT 抢先 exit，
   完成事件被误报成故障，验收人还得多跑一轮取证才能确认其实是全绿）

## 6. 根卡中途被自动分解成阶段卡：先把「已完成」浇进阶段卡

根卡在跑时被 auto-decomposer 拆成阶段卡，新阶段 worker 是全新会话，不知道根卡
run 已完成什么——会从头重做昂贵的验证（256G 逐字节 cmp 级别）。分解落库后
立即给每张阶段卡 comment 浇已完成事实（根卡 run 号 + 已验项清单 + 「先核验
勿重做」），且要在阶段卡被 dispatcher 拾取前浇进去。阶段卡重验后的结论与根卡
历史结论冲突时，以更晚的独立验证为准并核对口径差异（实测 vs 理论值），不按
先来后到裁决。

## 7. 冻结验收线被后续用户裁决架空：重裁留痕，不硬凑也不默赦

卡面冻结的验收判据依赖某个语境前提（如「raw 终将回迁外置」），用户后续裁决
推翻该前提（如「Docker 永久内置」）后，worker 会因达不到旧线而 block 呈
A/B/C 选项。处置：先查判据前提是否已被推翻——被推翻则在卡上重裁，四件套
齐上：引用推翻性裁决做依据、按新语境重估安全边界（对照现存告警线余量）、
随裁决附守护措施（prune 纪律/水位告警线/衍生地雷另立卡）、注明「用户可推翻」；
然后 unblock。禁两条歧路：逼 worker 硬凑死线（会诱发破坏性操作凑数），或
口头放行不留痕（下次审计无据）。

## Pitfalls

- 心跳新鲜 + 产物零增量 ≠ 停滞：读必读 context 阶段本就无写动作，判据与
  ETA 口径归 operational-status-reporting，勿据低 CPU 催办。
- 停机指令只对点名卡生效：未点名卡照跑，勿连带 block 整个 DAG。
