# 查新/撞车检查程序（scoop-check）

> 来源：microsoft/ResearchStudio-Idea `skills/scoop_check`（MIT；2026-11-19 融合收缩；tarball 正本 `~/.hermes/shared/research/20261119-researchstudio-idea/rs-src/`）。上游的 Claude Code 工具引用（WebFetch/Read/AskUserQuestion/TaskCreate）已 hermes 化为 web_extract/read_file/免追问。
> 触发：发布「首创/无先例/填补空白」类断言前；调研报告 gap 节定稿前；融合任务宣称「集群空白」前的语义查重升级。
> 两输入：**研究问题** + **主张的新颖点**（novelty claim——新方法/新定理/新数据集/新框架/新洞见）。缺失或含混时按最合理推断继续，全程不追问用户（V5 条目的操作面）。

## 七步程序

### 1. 四轴分解主张

- **problem framing**：任务定义、输入输出、评测口径。
- **core mechanism**：技术贡献本体——架构/算法/证明技巧/数据构造。
- **key insight**：凭什么成立；前 SOTA 缺的是什么。
- **application domain**：适用面与广度。

### 2. 三问检索 + 记忆增广

- Q1 原问题复述；Q2 宽域 3-5 词；Q3 方法签名 5-8 词。
- 三问都走 `paper-search.md` 配方；结果合并后按规范标题去重。**要摘要字段走 programmatic API**（stdout 不带摘要）——驱动脚本样例：`~/.hermes/shared/research/20261119-researchstudio-idea/scoopcheck-exercise/run_search.py`（三问合并去重+triage TSV 一次产出）。
- 记忆召回补漏：补 0-5 条高置信相关文献，标 `Source: model-recall`，与检索结果去重，细节不确定留空（E17）。**漏掉 canonical reference 是查新失败最常见的方式**——检索靠关键词匹配，系统性漏掉表述不同法的地标工作。

### 3. 摘要级 triage

每篇记 8 字段：Title / Date / 四轴各一句 / **overlap score**（摘要级四轴疑似匹配数 0-4）/ Source。摘要常把方法细节埋在正文，此分只是 triage 信号非终判。

### 4. 候选筛选（cap 3-7 篇）

命中任一即候选：overlap≥2；**核心机制轴单独匹配**（最危险的重合，即使域和框架都不同）；同窄子域 24 个月内（近邻最可能预判了贡献）；摘要含糊到不能安全排除。检索池大没关系，此处收口；不足 3 篇降阈补位保深读覆盖。

### 5. 全文深读（预算制）

- 工具：`CLAUDE_PROJECT_DIR=<任务工作区> bash <本skill目录>/scripts/scoop-check/fetch_paper.sh <PDF_URL> <slug>`——curl 下载 → `file` 验真 PDF（拦 HTML 错误页）→ `pdftotext -layout` → plain pdftotext → pdfplumber/pymupdf 兜底；产物 `<工作区>/papers/<slug>.{pdf,txt}`，末行打 .txt 路径。
- arXiv 链接转 PDF：`/abs/<id>` → `/pdf/<id>.pdf`。
- **预算 = 3 段具体引文**：钉住问题设定/核心机制/范围假设各一段即停，禁整篇精读；超长文献（学位论文/综述/大附录）限读引言+方法+结论/局限并记部分覆盖。
- verified 记录**取代**摘要级记录：四轴 verified 版 + venue + 假设与适用范围 + 最近邻原文引文。
- 摘要级高重合但全文证伪（不同设定/实质不同机制）→ 降级并记理由；反向同理。取不到全文（付费墙/403/扫描件）→ web_extract 问摘要页 + 显式记录局限，禁假装读过全文。

### 6. 比对定级

`level = 5 − 匹配轴数`：

| 匹配轴数 | 级 | 标签 |
|---|---|---|
| 0 | 5 | 无重合（最 novel） |
| 1 | 4 | 低重合 |
| 2 | 3 | 中重合（delta 可辩护但必须显式写） |
| 3 | 2 | 高重合（delta 押单轴，脆——锐化或重构） |
| 4 | 1 | 全撞（建议重构贡献表述） |

**总判取 worst-case**：最近邻一篇就封顶整体新颖性（所有先例取最小 level）。零先例 = L5。

### 7. delta 陈述

> 不同于 [最近邻工作]（在假设 Y 下做 X），本工作 [做 X′ / 弃 Y / 扩到 Z]，带来 [可测收益]。

三槽（最近邻是谁 / 差异在哪个轴 / 收益是什么）必须具体——「扩展到新场景」这类泛话等于没写。**写不出一句立得住的 delta = 主张大概率撞车**：明说并点名是哪篇堵住了它，不硬凑句子。最近邻来自 Step 5 verified 记录时，假设/机制措辞直接取自原文。

## 纪律

- **负结果即证据**：彻底搜空本身支撑新颖性，把用过的 query 全部记进报告。
- 每步产物落盘 `step{N}.md`（任务工作区），供下游机械对账（锚点对账法可复用）。
- **「审查标签是输入不是门」**：摘要级/初判 label 可被全文执行证据推翻，推翻必记理由——与集群「不信自报、fail 须执行证据」纪律同构（来源 idea_spark 质量契约）。
- 零先例时禁编造「相关但不同」的邻居撑场面。
- 修订是 patch-only：多操作可指向同一 target，覆盖全部 target、同步受影响字段、删过时重复文本、保护字段不动（来源 idea_spark 修订纪律）。

## 报告五节（固定顺序，不省略）

1. **Verdict**：级数+标签（如「Level 3 — Medium Overlap」）+ 一段点名驱动判定的具体论文。
2. **Delta**：一句 delta 陈述；写不出则明说+点名堵截先例。
3. **分解主张**：四轴列表。
4. **结构化文献**：全部去重篇目+8 字段，禁截断；零结果则明说并列出空手 query。
5. **比对表**：主张先行，每篇先例四轴逐项 + 篇级 level。
