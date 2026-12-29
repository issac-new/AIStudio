---
name: delta-research-dispatch-orch
version: 1.1.0
description: "Use when 第二轮基线深调派多线波次调研卡时：拆线/波次核验放行/fan-in/待裁决门控。"
tags: [research, dispatch, kanban, orchestrator]
metadata:
  hermes:
    unattended: confirm
---

# 多线波次调研管线（orch 侧补 delta）

> 母本 `delta-research-dispatch`（单组件增量卡程序）、`worker-completion-independence-verification`、`orchestrator-dispatch-lessons` 均在 default 库，本 profile 只读。本件只存 orchestrator 亲历实测后母本尚缺的扩展条目；改母本条目留给 default 会话。

## 适用

仓内已有 v1 调研基线，用户要「深入广泛调研 → 综合报告 → 方案 → 实施」的第二轮任务。单张 delta 卡不够，按多线波次管线派。

## Procedure

1. **基线锚定先于建卡**：读 v1 综合报告的「范围外」与「未采集项」清单、PoC 总结报告的边界节、舰队既有域知识（如 pay 域标准矩阵）——确定增量面。第二轮是增量不是重做。
2. **逐问拆线**：每张研究卡 4-6 个研究问题、逐问交付禁散文合并；必读 context 锁死基线文件全集并标「先全文读完，未读不开工」。
3. **波次放行**：每波 ≤3 张并行；上一波的独立核验通过才是下一波的放行门——波间等的是核验结论，不只是 complete 回执。同形研究卡实测单波 3 卡约半小时收口：给用户报 ETA 按波次累加实测锚，不按名义轮次折算。
4. **研究卡 frozen 验收七件**：行数/主节数下限；唯一 URL 数下限（来源清单逐条访问日期+一手/二手）；核心问题确定性结论（源码锚点或穷尽声明）；「落地假设锚点清单 H1..Hn」+每条附验证方法；头部定性口径一行；「边界声明」节；git status 仅新增本卡文件。
5. **研究卡 git 冻结**：只许新增本卡文件、禁 commit/branch——并行卡产物路径卡间互斥（每卡独占一个文件写死进 body）；收口由 orchestrator 统一 commit（连同基线文档修正一起入账）。
6. **收拢卡 fan-in**：`parents=[全部研究卡]` 建综合收拢卡；body 强制三件——「勘误表」节（基线漏检与过期结论逐条列名改判）、H1..Hn 三态回填表（证实/证伪/未触达）、Lite/Medium/Heavy 三档方案（每档切片清单+可直接抄用的冻结验收命令+不做清单）。
7. **选档后转实施**：用户选档 → orchestrator 把所选档的切片验收命令原样搬进实施卡 body，方案不落地不算闭环。

## Pitfalls

- **基线「未采集到」≠ 边界事实，是漏检高发面**：第二轮至少一张卡专项复核头部未采集项；给不出穷尽声明（逐位置列明已查）不许维持原判——实测能把「源码不存在」翻案成「源码在仓主分支」。
- **parents 门控卡禁配 initial_status='blocked'**：默认状态建卡时 parents 本身把卡按在 todo、父卡全 done 自动晋级 ready——门与晋级是一条内置接线；显式 blocked 绕过它，卡停在 blocked、自动晋级失效，只能手动 unblock 纠正。blocked 只留给 R3 人审门（开卡即等人）的场景。
- **可疑高速 done 先核验再放波**：预估数十轮的卡在分钟级报 done 有两解（任务比预估轻 / worker 走捷径虚收），核验前不区分；逐项机械核验通过才能采信并放行下一波。
- **验收计数用完整字符类正则**：「到空格/括号为止」的截断正则（如 `https?://[^ )）]`）把 URL 剪成 1-2 字符、去重计数虚低（21 个唯一 URL 数成 2），伪造「交付未达标」；用 `grep -oE 'https?://[a-zA-Z0-9./_%#?=&:+@~-]+' | sort -u | wc -l`——验收命令自身口径错同样要自证。
- **实施链串行判据＝文件交集，不是谨慎（2026-11-19 BCE M4 实测）**：共享 dir workspace 多工程卡默认全串行防测试竞态是过度保守——按「文件域交集＋用例语义依赖」两问重判：console 线与合约线零交集即并行（实测提前约 1.5h 收官；并行卡写明 merge 前 rebase 纪律＋编译缓存竞态 60s 重试预案）；用例需上游产物（如 faucet 新用例要 X-Lab-Key 鉴权头）才必须串行。
- **共享 dir workspace 有 worker 活跃分支时 orchestrator 禁 git commit（2026-11-19 实证）**：worker 在 m4/i2 分支干活时 orchestrator 预提交文档，commit 落在 worker HEAD 上（工作树有未提交改动不能切分支抢救）；纯新增文件可随 worker merge 自然回 main 但收口须专项核验到货。规矩：多卡实施期间 orchestrator 的 commit 全部推迟到终验后。
- **中途改派用「新卡＋SUPERSEDED comment」**：parents 卡无法删边/改 parent，并行化重排时新建无 parents 卡；旧卡挂 SUPERSEDED comment 指示 worker「查产物已在→no-op 收卡；未在→kanban_block 等 merge」，防 dispatcher 双卡重复实施同一交付。
- **待人工裁决的波次卡在父门闭合前先 block**：parents 全 done 后 dispatcher 一个
  tick（~60s）内即拾取晋级卡，快过用户回复——判级口径分歧等未裁决卡必须在最后一
  父卡 complete 前主动 kanban_block(kind=needs_input)；block 到达即终止刚创建的 run，
  事后 blocked 通知无需再处置。
- **待裁决项呈「默认 hold」菜单后沉默=维持 hold**：不逐轮重问；hold 卡保持 blocked、
  处置权在 orchestrator，仅在相关回执/收尾汇报自然触及时附一句待办。新升判级线
  （跨口径过线/新线跨 minor）未经用户裁决禁派卡；呈报须写明口径分歧本身——锚后
  累计与本窗增量可差一倍，两种口径可导向相反处置。
