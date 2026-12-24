---
name: skill-frontmatter-batch-editing
description: 批量给技能库补/改 frontmatter 字段时用：三形态分支、幂等备份、分母净化、冒烟验收。
version: 1.2.0
metadata:
  hermes:
    unattended: confirm
    tags: [skills, frontmatter, batch-edit, metadata, audit]
    related_skills: [skill-fleet-consistency-audit, skill-library-maintenance, skill-board-scoping]
---

# 技能库 frontmatter 批量编辑力学

一类活：给几十上百个 SKILL.md 批量补/改 frontmatter 字段（`unattended` 适行标注、
`related_skills`、`tags`、`platforms` 等）。单件手改可行但不可完成；批量脚本一错就是
半批损坏状态。本件只讲批量这一层的力学，字段语义（如 L5 三值闭集 `ok`/`confirm`/
`interactive` 各指什么、判红判绿规则）以 `skill-fleet-consistency-audit` 为准。

## 一、先只读侦察，再动手

**禁止**跳过侦察直接写。要数出三件事：

1. **形态分布**：frontmatter 里目标字段的宿主块有几种形态——
   - `metadata:\n  hermes:` 已在（插一行即可）
   - 有 `metadata:` 但**无 `hermes:` 子块**（插两行）
   - **完全没有 `metadata:` 块**（在收尾 `---` 前追加三行）
   三种都真实存在，不是理论分支。只写一支的脚本会在第 N 件 `assert` 击穿整批，
   前面几件已写、后面全未写，留下**半批状态**。
2. **分母**：本次要改的是哪些技能（见第三节排除项）。
3. **已标注者**：用 `^\s*<字段名>:\s*\w+` 检索，得到的集合就是幂等要跳过的。

## 二、写入三条硬规则

1. **写前逐件备份**：`shutil.copy(p, p + '.bak-<tag>')`，`<tag>` 用本次语义不太可能
   撞车的短串（如字段名）。备份让半批损坏可回溯，也是复查时的对照物。
2. **幂等跳过**：已有该字段直接 `print('ALREADY', ...)` 并计入完成数——脚本可重跑，
   不会重复写入、不会重复备份、不会把值改乱。批量脚本默认要能安全重跑两遍。
3. **改完必回读自证**：重扫一遍解析出「已标注 N 件 / 分布 {值: 计数}」并打印。
   `N` 必须等于本次目标集合大小，不等于就是有件没写进去。

## 三、分母净化（否则结论是噪声）

glob `**/SKILL.md` 会同时收进**不属于索引面**的东西：

- `references/**/SKILL.md`——上游附带的提示词包/参考载荷自带的 frontmatter，
  格式遵循上游而非本集群，YAML 非法的很常见；
- `archive/`、`skills-archive/`、`.bak*` 镜像。

两处都要在扫描时 `continue` 掉。**任何「N 件有问题」的结论都要先说明分母怎么圈定**；
分母含参考载荷时先剔再数。未剔时的典型假告警：报出一串 YAML 解析失败，逐件核验后
全部是上游原装参考文件，一件都不是索引面技能。

## 四、验收三步（缺一不算完成）

1. **解析统计对账**：目标集合逐件能解析出字段值，且值在允许闭集内。
2. **运行时冒烟**：`hermes -z 'ok' --skills <抽查的技能名>` 输出无 `Unknown skill`——
   frontmatter 改坏了会直接导致技能加载失败，静默通过解析不代表加载正常。
3. **集群完整性**：跑 `~/.hermes/profiles/orchestrator/scripts/master_integrity_check.py`
   （断链/数量骤降/引用无实体），确认批量写没有把目录结构搞出漂移。

## 五、范围选择：先消费面，不按字母序全量刷

存量全未标注时，**不要**按字母序从 a 刷到 z。先确定谁在被消费：grep 调度脚本树
（夜间 loop / cron 入口）里实际引用的技能集，这批一次标完；其余按消费面扩展逐步补。
理由很实际——只有被无人值守链路引用的技能，标注值才有派工后果（`confirm` 出现在
无人值守链路 = 该链路审计红）；没人调用的技能标成什么都暂时不改变任何行为。

## 六、跨 profile 只读边界（不是故障，是保护）

本集群的 profile 技能目录常是共享池符号链接（`profiles/<p>/skills/<分类>` →
`~/.hermes/skills/<分类>`）。对这类技能调 `skill_manage(action=patch)` 会被拒，
报「exists in profile 'default'」。这是**正确的跨 profile 写保护**，不是工具坏了。
处置：

- 要改的规则属于 generic 池 → 在 `hermes -p default` 会话或直接编辑文件；
- 要在本 profile 留档 → 建本 profile 本地技能承载，或在回复里明确列出待改项交人工；
- **不要**为了绕开拒绝而在本 profile 新建同名副本——会造成双事实源。

## 七、description 变更须配触发回归（2026-12-03 增 v1.1.0、2026-12-24 增 v1.2.0；来源：addyosmani/agent-skills #620/#823 L035 轮 + #870 v0.6.21 轮）

改任何技能的 description（路由面）时，同一批必须配一组触发正例＋一组相邻负例回归，结果留证：
description 是调度路由的唯一依据，一句话改动可能让原本触发的场景静默失效、或让相邻场景误触发。
上游样板：performance-optimization 只增一句触发条件，配套两组 plugin evals（正例 12/12 由 0 → 全触发、
负例 9 相邻提示不误触）＋一条 graded case（实测修复留证）。本侧承接：技能级评测工具链用
agent-eval-system-design §9 的 skill_eval.py 两臂对照；批量编辑完成后在验收步追加——
改动过 description 的每个技能，跑正例（该触发）＋负例（相邻不误触）各至少一组，结果写进交付说明。

**多子句触发句逐子句配正例（v1.2.0 增补）**：description 触发句含多个子句时，每个子句须分别配正例回归。上游样板 `perf-fires-on-why-slow` 把「optimize this function」与「why is this function slow?」两半分别评测：去句 0/12、带句 12/12（addyosmani/agent-skills v0.6.21 #870/640c7a8，evals/plugin/perf-fires-on-why-slow/prompt.md）。只给整句单一正例，半句失效会静默漏检——与 v1.1.0 的正负例对是同一判据的两面：负例防误触，逐子句正例防半句失效。
