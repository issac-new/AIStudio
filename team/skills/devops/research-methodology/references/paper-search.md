# 多源文献检索配方（paper-search）

> 来源：microsoft/ResearchStudio-Idea `skills/paper_search`（MIT；2026-11-19 融合；tarball 正本 `~/.hermes/shared/research/20261119-researchstudio-idea/rs-src/`）。
> 定位：学术文献的**可执行多源检索工具面**。信源选择与合规纪律（知网/Sci-Hub 禁用等）单一事实源在 `source-map.md` §2，本配方不重复。

## 工具与用法

脚本 `scripts/paper-search/search_papers.py`，纯 Python stdlib（openreview 源额外需 `openreview-py`；Google Scholar 源默认禁用需 `scholarly`）。六 API 源并发子进程、源内串行、有界重试（默认 4 次）、单源失败不炸全局（stderr 报错、其余源继续）。

```bash
S=<本skill目录>/scripts/paper-search/search_papers.py
# 基础：六源全开（arxiv dblp open_alex openreview semantic_scholar crossref）
python3 "$S" --query "long context LLM information loss" --start-year 2024 --end-year 2026 --max-papers 10
# 限源 + 多查询并集（| 分隔，结果合并去重后对合并词集排序）
python3 "$S" --queries "diffusion watermarking|latent-space watermark" --start-year 2024 --end-year 2026 \
  --sources arxiv semantic_scholar openreview
# 噪音过滤（唯一过滤器，显式打印删了多少；省略=全保留）
python3 "$S" --query "..." --start-year 2024 --end-year 2026 --min-score 2
# 逐源原始视图（不去重不排序）
python3 "$S" --query "..." --start-year 2024 --end-year 2026 --raw
```

**上游文档漂移警示**：上游 SKILL.md 写 `--json <path>`，实际 CLI 无此参数（2026-11-19 `--help` 实测）——要结构化数据（含摘要字段）用 python 直接调 `search_papers()` 模块函数（用法见 tarball 内 `paper_search/references/programmatic_api.md`）或解析 stdout。

## 实测限流纪律（2026-11-19 本机实测）

- **匿名稳的源**：open_alex、crossref（实测 3+3 命中、去重排序 provenance 正常）。
- **易 429**：arxiv、semantic_scholar（实测连坐 429，重试耗尽后优雅降级 0 hits 不炸全局）——semantic_scholar 可配 `SEMANTICSCHOLAR_API_KEY`（.env 或环境变量）提额；arXiv 模块自带跨进程 4s 文件锁节流（`arxiv_search_throttle.lock`），勿绕过模块直连 API。
- dblp 偶发 JSON 解析错误（实测一次），单源报错不影响其余源。

## 后处理纪律（默认开启）

1. 跨源去重：DOI → arXiv id → 规范化标题三级匹配；合并记录保留最高信号源字段 + 最大引用数 + `Sources:` provenance 行。
2. 词法相关性排序（对查询词集打分）。
3. survey/review 标题打 `[survey]` 标记**下沉排尾、永不删**。
4. `--min-score` 是唯一过滤器且必须打印删了多少条。

## 语义过滤（每次检索后必跑，S11 条目的操作面）

词法分只排序不理解：会放进通用词噪音、漏掉纯同义匹配（「生成模型 IP 保护」对「watermarking」查询打 0 分却可能是最近先例）。所以模型自己读摘要逐篇判 relevant/irrelevant：

- 判据 = **用户原始问题**，不是改写的检索式（改写有损）。
- 题名+摘要都读；没读摘要的篇目不许判 irrelevant。
- **不确定 = 保留**。用户看不到被删的，举证责任在删不在留。
- 被删集不展示，但未过滤全量记录须落盘可审计（stdout 重定向或程序化调用存 JSON）——这是用户复核误删的唯一通道。
- 存活集**全量呈现**：表格+摘要只增不替，禁为省空间折叠成 digest。
- 此判断禁降级到便宜/快档模型——「相关」的边界只在用户问题里，便宜档系统性误判邻域工作且错误在硬过滤下不可见不可恢复。

## model_knowledge 增广（第 7 伪源，E17 条目的操作面）

API 检索高精确低召回的两类固定盲区：奠基老文（BERT/ResNet 级「人人都引但关键词查不到」）与跨学科经典。检索完成后模型从训练记忆补 5-10 条：

- 与 API 结果去重（规范化标题 + arXiv id/DOI）。
- 不确定的标 `(uncertain — verify)`，年份/venue/作者记不清就留空，不猜。
- 凑不出 5 条就少给，空节诚实——**幻觉文献与真文献在表格里无法区分**。

## 边界

- 单源 arXiv 速查 → `research/arxiv` skill（curl 直连更轻）；系统文献调研/查新（scoop-check 的三问检索）→ 本工具。
- deep-research-workflow 的文献检索步骤可用本工具执行；本配方只管工具面，不编排工作流。
