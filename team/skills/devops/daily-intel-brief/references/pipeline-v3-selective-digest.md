# Pipeline v3：精选替读模式（2026-08-14 上线，替代搜狗聚合版）

## 产品定位（用户多轮纠偏后确立）

用户核心诉求只有一句话：**"降低我阅读相关公众号和文章的时间"**（每天预算 10 分钟）。

- 用户标杆文章：DeepSeek Harness 深度体验那类——有工程细节、有数据、读完有收获
- **聚合 ≠ 价值**：曾做过 73 篇/356 篇聚合版（标题罗列/正文抓取全失败/行动清单是死模板），用户连续评价"样子货""垃圾""没实际价值的标题"，全部废弃
- 正确形态：**精选 3-5 篇 + 每篇 3 句话替读摘要**（①这篇讲什么 ②核心数据/技术点 ③值不值得点开原文），5 分钟可读完

## 选文标准

- 优先：新模型/工具发布+工程细节、安全漏洞+技术分析、开源项目+实际可用、行业趋势+数据支撑
- 排除：纯学术理论、招聘/会议/活动新闻、泛泛而谈、英文新闻（除非有落地价值）

## Pipeline 步骤

脚本：`~/hermes-docker-sandbox/workspace/<nightly-loop-repo>/scripts/daily_intel_v3.py` + `article_fetcher.py`，cron job `fa8b11f3d382` 每天 22:00 触发，LLM（cron prompt 驱动）执行精选。

1. **RSS 拉取**（已验证可达的 3 源）：量子位 `qbitai.com/feed`、InfoQ `infoq.cn/feed`、FreeBuf `freebuf.com/feed`。⚠️ 机器之心和 36氪的 RSS 返回 JS 反爬 HTML 占位（HTTP 200 但非 XML feed），无备用端点——**不要用**。
2. **规则过滤打分**：排除招聘/会议/日报/盘点类标题；按关键词（发布/开源/漏洞/架构/DeepSeek/GLM/Claude…）打分，取前 15 篇候选。
3. **正文抓取**：`article_fetcher.py`（HTMLParser 跳过 script/style/nav/header/footer，提取段落文本）。实测 15/15 成功，量子位/FreeBuf/InfoQ 均可抓到 2K-23K 字正文。带当日缓存（同 URL 不重复抓）。
4. **LLM 精选（核心步骤，必须 LLM 亲自做）**：读 15 篇正文，按选文标准选出 3-5 篇，为每篇写 3 句话替读摘要。**纯规则提取做不到替读**（RSS description 常常就是标题本身，机械摘要只会复述标题——这是聚合版失败的技术根源）。
5. **PDF 生成**：HTML+CSS → Chrome headless。参数必须含 `--no-pdf-header-footer --print-to-pdf-no-header`；CSS 必须含 `@media print{@page{margin:0}} body{margin:12mm 14mm}`。模板：`reports/intel_v3_2026-08-14.html`。
6. **推送微信**：文字摘要 + `MEDIA:<pdf>` 附件，一条消息发完整 PDF（禁拆碎消息）。
7. **发送前必过 report-quality-gates skill 的 7 项检查**。

## 技术要点（正文抓取器 article_fetcher.py）

- HTMLParser 子类：SKIP_TAGS = {script, style, nav, header, footer, aside, noscript, iframe}；在结束标签（p/div/section/article/li/h1-h4/blockquote）处收割段落，长度 >15 字才收
- 编码探测顺序：utf-8 → gb18030 → gbk
- 清理：`&[a-z]+;` / `&#\d+;` 实体、连续空行
- 失败返回 `[抓取失败: 原因]` 字符串（调用方按 text_len > 200 过滤）

## 废弃路径（搜狗微信抓取）失败档案

- 微信公众号是封闭生态反爬极强：签名 URL 过期后 `js_content` 提取 0 字，正文抓取失败率 >90%（73 篇只 3 篇有正文）
- 即使抓到正文，纯规则摘要=样子货（机械提取的"关键句"只是原文复读）
- 聚合 73/356 篇增加而非减少阅读负担——用户要的是"替我读"，不是"替我收集"
- 用户在方案 A（browser 绕反爬）/B（RSS 换源）/C（停推）/D（手动）中明确选了 B
