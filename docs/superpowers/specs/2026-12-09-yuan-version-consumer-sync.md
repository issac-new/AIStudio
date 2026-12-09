# 2026-12-09 yuan 版本进位随批（v2.107.3 消费面同步）

> 状态：已完成实现与验证（2026-12-09）。工作树 `.claude/worktrees/yuan-ver-bump`（分支 `fix/yuan-version-bump-2073`，自远端主干 d58ae4ce7 起）。依据：技能词法回移批（2026-12-09-swarm-yuan-assets-lexical-backport）把技能 CHANGELOG 与发布清单进位到 v2.107.3 后，product-tests 的 11 例失败全是「当前值语境」消费点仍写 v2.107.2——本批把消费面一次性改齐。前序规格：2026-12-09-swarm-yuan-assets-lexical-backport.md（本批是其漏项的补齐：CHANGELOG/清单进位时漏改消费面）。

写给谁看：本仓 AI 会话与后续接手者，用来判断 yuan 版本号的消费面清单与进位顺序。

## 变更

1. **13 个文件 20 处 v2.107.2 → v2.107.3**（验收见「验证」第 1 条）：培训手册 html（2）、交互培训 html（1）、技术指南 html（5）、设计导读（3）、研发指南（2）、运维参考（1）、培训与用户手册（1）、技术白皮书（1，版本陈述句）、windows-x64-setup（1）、离线模板 README-windows（1）、team README 中英（2）、complete-training-manual.test.ts 的期望值（1）。
2. **本批不做**：历史规格（2026-10-23 design-ledger、各发版规格）里的 v2.107.2 是历史记录不改；skills/swarm-yuan/CHANGELOG 的历史条目不改。

## 决策记录

| # | 决策 | 依据 | 备选与否决理由 |
|---|---|---|---|
| D1 | 以 version-current-values-guard 的失败面＋全仓 grep 双口径定改动清单 | 守门测试给出「当前值语境」的权威面；全仓 grep 兜住守门未覆盖但同句式的站点（技术指南 html 5 处就是全仓扫描多找出来的） | 只修守门点名的（否决：技术指南 html 5 处漏改，下次其他测试再红） |
| D2 | 历史规格里的 v2.107.2 不改 | 规格是决策事实源，历史条目记录当时的版本进位动作 | 全部替换（否决：篡改历史记录） |

## 验证

1. **守门**：version-current-values-guard 14/14；白皮书守门 20/20（含 7 条锚点）；complete-training-manual 与 interactive-training-manual 全过。
2. **清零复核**：消费面（custom/docs/manuals/team/scripts/offline-template/windows-x64-setup）grep v2.107.2 零命中。
3. 合并档回归由主检出推送前一轮覆盖。

**未做与未验证**

- 无（本批为纯数字同步；CI 由推送后的 product-tests 复核）。

## 任务卡七项

### 业务完成条件

version-current-values-guard 与两个手册契约测试全绿；消费面 v2.107.2 清零。

### 输入与来源

product-tests 11 例失败的失败信息（守门逐条点名）；技能词法回移批的 CHANGELOG 进位。

### 工作流边界

只改版本数字消费点；不动历史规格与技能 CHANGELOG 历史；不推送（合并推送按仓规另走借卡与归还）。

### 工具与副作用

vitest。副作用：无（纯数字同步）。

### 结果与证据

见「验证」。

### 异常与恢复

回滚方式：还原对应提交。

### 验收反例

- 守门仍有「捕获到非当前值」。
- 历史规格里的 v2.107.2 被改掉。

## 设计文档影响

DESIGN_SYNC: none

纯版本数字同步；版本号只说明发布载体（白皮书原句），不涉及设计决定、契约或阈值变化。
