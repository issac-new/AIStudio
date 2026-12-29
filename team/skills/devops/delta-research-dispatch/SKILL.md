---
name: delta-research-dispatch
version: 1.4.0
description: "派发上游增量(delta)调研卡的程序与验收模板。Use when 台账判级后要把 🔴 线转为增量调研卡。"
tags: [research, dispatch, delta, kanban]
metadata:
  hermes:
    unattended: ok
---

# 增量(delta)调研卡派发程序

> 触发：组件台账刷新后 🔴 线需派增量调研卡（上游活跃、基线报告落后）。上游实测方法归 skill `tech-component-ledger-refresh-orch`（读无边界，勿在此重述 gh api 细节）。

## Procedure

1. **基线三锚先定位再建卡**：基线报告路径、基线版本锚（HEAD sha / tag）、本机在役面（如常驻 runtime 技能）。仓库名从基线报告/卡 body 抓 github.com 正名——凭印象写 owner 是混记头号来源。**路径先 test -f 验活再写进卡**；报告若已佚失（旧调研 workspace 被清理是常态），从原调研卡的 complete handoff 抢救基线——kanban_show 原卡，metadata 的 findings/artifacts_produced 摘要通常带结论编号（如 T1-F1）与 file:line 锚点，整理成基线存档（如 `BASELINE-ARCHIVE.md`）写进本次调研目录，卡内必读 context 指向存档而非失踪路径。报告佚失不阻断增量调研（融合产物+版本锚仍在），缺基线结论清单才会让 worker 把 delta 做成全量重跑。
1. **基线三锚先定位再建卡**：基线报告路径、基线版本锚（HEAD sha / tag）、本机在役面（如常驻 runtime 技能）。仓库名从基线报告/卡 body 抓 github.com 正名——凭印象写 owner 是混记头号来源。
2. **建卡五要素**（缺一即验收漏洞）：①基线→现版区间 ②必读 context（基线报告路径+在役面路径，标注「先全文读完」）③工作步骤（compare 全量拉取→主题聚类→基线过期结论清单→三档建议→落盘）④frozen 验收清单 ⑤收尾契约。落盘路径写死为 `<调研区>/<组件>-delta-<日期>/<组件>-delta-<日期>.md`，目录不存在则 worker 自建。
3. **frozen 验收清单四件**（本 fleet 实测最优形状）：
   - 增量 commit 全量拉取（compare API 的 ahead_by 精确值，禁封顶近似入报告）
   - 主题聚类表 + 基线过期结论清单（逐条引基线报告原节编号）
   - 三档吸收建议：必吸收/可选/不吸收，逐项附理由与 file:line 锚点
   - 关键论断带 commit sha / tag 锚点；落盘路径与卡面一致
4. **建卡必显式 board**：kanban 工具不传 board 落遗留根库（卡能跑但板内不可见、易被重复派生）；目标板写死。
5. **并行派发与预算**：互不依赖的 delta 卡一次建 2-3 张并行（同 assignee 并行位上限约 5）；body 首行写 `> 预估 ~N 轮`；单卡 goal_mode 不必要，delta 类 25-30 轮常规收敛。
6. **收口验收**：worker complete 后独立核验四件——报告存在且行数合理（>100 行）、头部含精确 commit 总数、三档建议节存在、基线过期清单引用了真实基线报告节。执行形态：全部 AC（grep 计数/行数/JSON 字段与枚举合法性）合成一个 terminal 块逐条 echo PASS/FAIL 一次跑完，禁逐条散跑——散跑易漏项且没有总账；JSON 清单类交付用 python Counter 附枚举分布（空字段数/非法枚举数）而非人眼。报告质量高时其勘误（如混记仓库、封顶修正）回写台账。**进度问询即推进点**：用户问进度先查卡态再汇报——调研卡已 done 时同轮跑收口验收并按第 8 条派吸收卡，勿报「仍在跑」的陈旧态。
6. **收口验收**：worker complete 后独立核验四件——报告存在且行数合理（>100 行）、头部含精确 commit 总数、三档建议节存在、基线过期清单引用了真实基线报告节。报告质量高时其勘误（如混记仓库、封顶修正）回写台账。
7. **收口后台账联动**：对应行改「delta 已完成」+ 判级降 🟡（吸收决策期）；台账判级汇总补该线摘要；AIStudio 同步仓 commit。
8. **吸收闭环（delta ≠ 终点）**：报告的「必吸收」项是派卡依据——按落点域分卡（skill 层增补合一张 worker-coder 卡；pay/hack 等域内文件刷新各一张轻卡），卡 body 逐项抄报告原节（含锚点 sha）+ frozen grep 验收词。同 assignee 同落点域的多项合一张卡（共享必读 context 与现状 grep，禁跨域机制混包），同岗并行 ≤2 张/波。**产新技能的吸收项落 staged 纪律**：新技能 frontmatter version 写 `1.0.0-staged` + staged_note（待派工方验收激活），卡面写「禁自激活」条款——激活由派工方验收后按 capability-ladder 执行，不随吸收卡收口自动生效。收口后机械 grep 验收（每组报告必吸收节的关键词在落点文件命中数>0），验收词清单直接用报告原文关键词，不自造。agent-skills/Autopt 类无必吸收项的报告以结论性收口，不硬造吸收卡。

## Pitfalls

- 基线快照常在外置盘调研区（如 hermes-docker-sandbox/workspace/research/），shared/research 未必有副本——建卡前 find 定位实际路径，勿写错必读 context。
- **delta 卡自身的落盘路径与 workspace 必须在持久层（shared/research/ 这类不被定时清理的目录），禁落在沙箱/scratch/可清理 workspace**——本卡报告就是下一次 delta 的基线锚，锚随 workspace 一起被清 = 本轮 delta 白跑且下轮回到「基线佚失」状态。建卡时 workspace_kind 用 dir 并给 shared/research 下的绝对路径。
- delta 报告经常反向勘误台账本身（仓库名混记/封顶近似/基线日期错）——收口时把勘误回写台账勘误节，勿只收报告。
- worker 用 compare API 会得出比台账 `since=` 法更精确的数（时区边界漏当日 commit）——台账旧值与报告新值不一致时以 compare 为准并记录差异。
- 派卡顺序：本机常驻 runtime 依赖的组件最前（过期风险实存）；纯方法论/survey 引用线殿后或不派。
- 吸收卡落点在 default 中央库 skill 时（如 prompt-injection-guard），worker 跨 profile 写会被拒——卡 body 预先注明按 orchestrator-profile-skill-writeback 纪律直接 patch 文件本体，勿让 worker 卡在权限上。
- **吸收卡收口必须落点文件 grep，不能只收卡面 done（2026-11-14 虚收判例）**：10-28 的 STANDARDS-MATRIX 刷新卡报 done，但 11-14 合并刷新时落点文件 grep 零命中+变更日志无条目——刷新从未落盘。跨 profile 域文件的吸收（尤其 pay/hack 域 references/）是虚收高发面；收口动作=对 frozen 验收词逐组 grep 落点文件本体，命中数>0 才算收。
- **宿主高载/网关回收夜的派卡节奏（2026-11-13/14 三轮 crash 波实证）**：网关 SIGTERM 回收与 loadavg>150 尖峰都会整波杀卡（含轻活卡），且滞后崩溃回执会重复送达多次——先查库态定新旧再动手；重派按「金丝雀先行，跨 5-7 分钟稳定窗存活再间隔放量」，连续三轮重派仍死于环境波 = 停车过夜（blocked 是安全停车位），勿烧轮次硬闯。
- **加删对与回摆核验以目标树为准（2026-12-03 增 v1.2.0，上游 OpenExecutive #1153）**：delta 报告判「上游有什么/版本里有什么」时，加删对（同段 add→remove）与回摆（回退后再加回且未随 tag 发布）会让 commit 历史与 notes 的表面结论反向出错——报告结论必须落到目标 tag/HEAD 的树核验（`git show <ref>:<path>`）；收口验收抽一条已发版 notes 条目对照树实测，只按 notes/commit message 盘点的判不合格（判例：v0.8.1 notes 载某条而树里没有）。与 `tech-component-ledger-refresh-orch`「盘点三查」同源分工：那边管台账刷新口径，这边管派卡与验收标准，不复制同段。
