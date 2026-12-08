# 2026-12-08 批六·文档与技能对齐：机制图订正、仓规 CI 清单、技能数字、决策台账退役

> 缘起：全面复盘批（`2026-12-08-full-retro-systemic-patterns.md`，由批一分支承载）第二类「写在文档里却没有检查」的文档项。用户裁决「按建议修复」。
> 读者：本仓 AI 会话与接手者，用来判断哪些文档与技能数字在本批对齐、哪些仓外动作留待执行。
> 状态：实施中，工作树 `.claude/worktrees/design-skill-alignment`（分支 `docs/design-skill-alignment`，自远端主干 96bbabe29 起）。

## 背景

- `docs/design/mechanism-map.md` 第 7、75、77 行把补丁 728 与 `agent/recovery_coordinator.py` 写成已有机制；仓内无 728 号补丁、无该文件（复盘核实），规格 `2026-11-02-mechanism-governance.md` 记为未立项。
- `AGENTS.md` 第 55 行只列两个 CI 工作流，实际 `.github/workflows/` 有五个。
- `skills/swarm-yuan/SKILL.md` 第 52 行写 45 种图表类型，`assets/facts.conf` 与实测均为 52。
- `.swarm-yuan/decisions.jsonl` 末条停在 2026-12-03，其后 37 份规格零条决策行；复盘批决策 D3 裁决退役。
- `docs/DESIGN.md` 的机制清单表缺任务卡单槽位（仓规第 14 条）与合并不变量两个在册机制。

## 变更

1. **机制图订正**（`docs/design/mechanism-map.md`）：第 7 行与 §5 标题、§5 首条都要标注「规划稿：补丁 728 未立项，`agent/recovery_coordinator.py` 不存在」，避免读者按图找工作。
2. **仓规 CI 清单**（`AGENTS.md` 第 55 行）：改为五个工作流并各给一句职责。
3. **技能数字**（`skills/swarm-yuan/SKILL.md` 第 52 行）：45 改为 52。
4. **决策台账退役**（`.swarm-yuan/decisions.jsonl`）：末尾追加一条退役声明行（机器可读 JSON），此后新增决策写进规格的「决策记录」段。
5. **设计正本**（`docs/DESIGN.md`）：任务卡单槽位与合并不变量并入「基线同步」既有行，不新增行（白皮书测试登记了 `DESIGN.md:2167` 锚点，新增行会让其下移一格）。
6. **仓外动作留待执行**（不在本批提交）：`aistudio-dev` 技能快照按当前仓状态重生成（`node scripts/skill-build.mjs`，主检出生效）；swarm-yuan 安装件在本轮批次合入后重装。两者改的是 `~/.agents/skills/` 与 `.claude/skills/`，不入库。

验收：`npx vitest run custom/__tests__/aistudio-technical-whitepaper.test.ts` 6 例全过（行锚点未偏移）；`node scripts/governance-lint.mjs` 不在本批门内但跑一次 0 problem；`grep -c recovery_coordinator docs/design/mechanism-map.md` 的命中都带「不存在/规划」。

## 决策记录

| # | 决策 | 依据 | 代价与备选 |
|---|---|---|---|
| D1 | 机制图标注规划稿而不是删除 §5 | 它记录了 run25 复盘的仲裁者设计意图，删除会丢历史判断 | 删整节（否决：历史信息有值） |
| D2 | DESIGN.md 并入既有行而不新增行 | 白皮书测试对 `DESIGN.md:2167` 有起始行断言，新增行会整体下移 | 新增行并重算锚点（否决：改测试登记面更大） |
| D3 | 决策台账退役而不是恢复写入 | 复盘批 D3 第二项；断更四天的事实说明实际流程已改用规格决策段 | 恢复写入并加执法（否决：37 份规格要补历史行，成本高且无信息增量） |
| D4 | 快照重生成与 swarm-yuan 重装记为仓外动作 | 两者改用户目录，不入库、不可在本批提交验证 | 本批执行（否决：需生成器全量重跑，属另一动作） |

## 验证

- [x] `npx vitest run custom/__tests__/aistudio-technical-whitepaper.test.ts`：6/6 通过（行锚点未偏移，含他途批补的 3.13 节覆盖行）。
- [x] `node scripts/governance-lint.mjs --budget`：0 problem（合并后复跑）（本批只改文档与技能正文，不新增机制）。
- [x] 机理图零悬空：`grep -n recovery_coordinator docs/design/mechanism-map.md` 的每一处都带「不存在/规划」：共 2 处，第 7 行带「规划」与「未立项」，第 77 行带「位置（规划）」与「文件不存在」（2026-12-08 推送后实测）。

仓外动作已在推送后执行（不在本批提交内）：`aistudio-dev` 快照经 `npm run skill:build` 重生成并手工订正过期字段；swarm-yuan 安装件 2026-12-08 22:54 重装为 `v1.0.29-overlay-49-g47817b3df`，分发面与仓内源逐字节一致，zcode 规则块渲染结果与既有内容一致（未改动 `~/.zcode/AGENTS.md`）。

## 任务卡七项

### 业务完成条件

机制图不再让读者按图找不存在的补丁与文件；仓规列全 CI 工作流；技能正文的图表类型数与清单一致；决策台账有明确的退役声明；设计正本列出任务卡单槽位与合并不变量。

### 输入与来源

全面复盘批规格；`docs/design/mechanism-map.md`；`AGENTS.md`；`skills/swarm-yuan/SKILL.md` 与 `assets/facts.conf`；`.swarm-yuan/decisions.jsonl`；`docs/DESIGN.md`；白皮书测试。

### 工作流边界

只改上述五份文本文件；不重生成技能快照（仓外动作）、不重装 swarm-yuan（仓外动作）、不改任何代码与测试、不增删 `docs/DESIGN.md` 的行。

### 工具与副作用

无运行时副作用。

### 结果与证据

五处文本修订与白皮书测试读数。

### 异常与恢复

锚点偏移导致白皮书测试红：把修订并入既有行或放到最后一个锚点之后；机制图与事实不符的后续发现：按 `2026-12-08-systemic-retro-pending-batch.md` 的 N39 台账立条。

### 验收反例

机制图仍指向不存在的 728/文件；仓规仍只列两个工作流；技能正文与清单数字不一致；决策台账既断更又没退役声明；设计正本新增行让白皮书锚点下移。

## 设计文档影响

DESIGN_SYNC: none（本批对 DESIGN.md「基线同步」行的修订已随批次合并兑现；本次提交只回填验证读数）
