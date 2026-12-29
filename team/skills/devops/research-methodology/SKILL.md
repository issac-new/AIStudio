---
name: research-methodology
description: Use when 调研开题/检索/证据/三角验证/报告/伦理检查、多源文献检索、查新/撞车判定时。64+1 条检查清单单一事实源：开题 T1-T6、检索 S1-S13、证据 E1-E18、验证 V1-V6、报告 R1-R14、伦理 L1-L8，附判例对照；一手信源地图见 references/source-map.md；多源文献检索工具见 references/paper-search.md；查新四轴判定见 references/scoop-check.md；15 个 ideation 模式卡见 references/ideation-patterns/。
version: 1.5.0
metadata:
  hermes:
    unattended: ok
    tags: [devops, research, methodology, checklist]
    related_skills: [deep-research-workflow, grounded-citations]
---

# 调研方法论（research-methodology）

> 底座规则。64 条清单本体见 `references/checklists.md`（2026-10-17 从 research/ 归档层恢复为 skill——历史报告称「新建 skill」但实际未落盘，本次补齐；2026-11-19 增补 S11/E17/V5/R13 四条，来源 ResearchStudio-Idea + CCFA-Skills；2026-11-20 增补 T6/S12/E18/V6/R14 五条，来源 K-Dense scientific-agent-skills，存档 shared/research/20261120-scientific-agent-skills/）。
> 下游消费方 `deep-research-workflow` 引用本 skill 为方法论来源；本 skill 是被引方，不反向依赖工作流。
> 专题配方：停维/闭源产品的历史工件考古（Wayback CDX/镜像替代/假件校验/工件账本/开源血统锚定）见 `references/defunct-product-artifacts.md`；六类一手信源地图（政府库/学术库/咨询报告/财报与投关/专业社区/业内人）见 `references/source-map.md`；多源文献检索（六 API 源去重/语义过滤/model-recall 增广）见 `references/paper-search.md`；查新四轴判定与 delta 陈述见 `references/scoop-check.md`；15 个 ideation 模式卡见 `references/ideation-patterns/`（三份均来源 microsoft/ResearchStudio-Idea，2026-11-19 融合，存档 shared/research/20261119-researchstudio-idea/）。

## 一、六段编号体系（用时查表，不用通读）

| 段 | 编号 | 管什么 | 何时过 |
|---|---|---|---|
| 开题 | T1-T6 | 问题边界/可答性/口径冻结/预注册 | 立项时 |
| 检索 | S1-S13 | 源选择/检索式/时效/多源交叉/硬过滤举证在删/计数对账/采集调用预算 | 检索与采集时 |
| 证据 | E1-E18 | 引文锚点/时效标注/证据分级/模型记忆召回溯源/证据绑定 | 引用时 |
| 三角验证 | V1-V6 | 回源比对/多源一致/矛盾裁决/查新四轴判定/复现优先 | 结论前 |
| 报告 | R1-R14 | 结论先行/结构/数字口径/交付前四向对账/可信度十问 | 成文时 |
| 伦理 | L1-L8 | 抓取合规/涉人数据/争议议题 | 全程 |

## 二、五条最常用纪律（从清单提炼）

1. **E 段证据分级**：每个关键结论标证据级（实测/官方源/转述/未验证），不许无源结论。
2. **V 段三角验证**：单源结论必须第二源交叉；两源矛盾时禁择优站队，双源并列 + 明示分歧。
3. **L 段伦理前置**：抓取前先核 robots/服务条款；涉人数据先过隐私红线（mandatory-privacy.md）。
4. **同名消歧前置**：调研具名产品/项目先建撞名对照表（每个同名异物一行：厂商/形态/与本主体关系）放报告§1，并声明本报告主体——撞名来源会污染全部下游检索式与引用。
5. **V6 复现优先**：能用「重跑已知数字」检验的主张优先复现——复现输出可与已发表值 diff，天然带 ground truth；执行复现成功≠判断质量成立（后者仍是人的裁决）。

## 三、与其他 skill 的分界

- `deep-research-workflow`：**工作流**（多源深调的流程编排）——引用本 skill 为规则底座。
- `grounded-citations`：**引文工具侧**（citation 生成与校验）。
- 本 skill：**方法论规则本体**——do work 前的检查清单。
