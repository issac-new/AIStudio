# Pipeline v3 架构与迁移记录（2026-08-14）

本文件记录 daily-intel-brief 从聚合模式到精选替读模式的完整迁移——三次失败迭代与最终通过验收的 v3 设计。

## 失败史（为什么废弃聚合模式）

| 版本 | 形态 | 用户反馈 | 根因 |
|------|------|---------|------|
| v1 搜狗微信 | 73篇标题罗列 | "样子货" | 搜狗反爬，正文抓取 70/73 失败；行动清单硬编码死模板 |
| v1.5 修复版 | 28篇Bing补充正文 | "都是些没实际价值的标题" | 有正文但只是数据罗列无提炼 |
| v2 RSS聚合 | 356篇命中/展示62篇 | "垃圾，都是些什么内容" | HN/arXiv 299篇学术论文淹没信号；【要点】字段只是标题复读 |
| v3 精选替读 | 15篇候选→精选5篇 | **"这个质量可以"** ✅ | LLM 亲自读正文做精选+替读摘要 |

根本教训：**用户要的不是"覆盖全"，是"替我省时间"**。聚合增加阅读负担；任何版本若文章数 >10 篇，方向已经错了。

## v3 管线（已固化为 cron fa8b11f3d382，每天22:00）

```
RSS拉取(量子位/InfoQ/FreeBuf) 
  → 规则打分过滤(排除学术/招聘/会议, 加分:模型发布/安全漏洞/工程实践)
  → 抓前15篇正文(article_fetcher.py, HTMLParser方案, 2s间隔, 当日md5缓存)
  → cache/v3_valid_today.json
  → LLM亲自精选3-5篇(cron agent本体执行, 每篇3句话替读摘要)
  → HTML→Chrome PDF(--no-pdf-header-footer, @media print margin:0)
  → pymupdf验证页眉页脚 → 微信推送(文字+MEDIA:pdf附件)
```

## article_fetcher.py 关键实现

HTMLParser 子类，SKIP_TAGS={script,style,nav,header,footer,aside,noscript,iframe} 跳过，段落级收集文本（>15字才算有效段落）。实测：量子位 6312字/InfoQ/FreeBuf 全部成功，15/15。通用网页可用（编码探测 utf-8→gb18030→gbk）。

## 数据源实测表（2026-08-14）

| 源 | 状态 | 判定方法 |
|---|---|---|
| 量子位 qbitai.com/feed | ✅ 10条/天 | feedparser 实际解析 |
| InfoQ infoq.cn/feed | ✅ 15-20条/天 | 同上 |
| FreeBuf freebuf.com/feed | ✅ 15-20条/天 | 安全类主力 |
| 机器之心 jiqizhixin.com/rss | ❌ DEAD | HTTP 200 但是 JS 反爬占位 HTML——**字节数探测会误判，必须解析 item 数** |
| 36氪 36kr.com/feed | ❌ DEAD | 同上 |
| Hacker News | ⚠️ 可达 | 英文，除非有落地价值不选 |
| arXiv cs.AI | ⚠️ 299条/天 | 学术为主，仅重大突破选 |

## 三个关键坑（v3 调试记录）

1. **hermes -z 子进程 401**：脚本内 `subprocess.run(['hermes','-z',...])` 返回 `HTTP 401: Missing Authentication header`。结论：LLM 精选必须由 cron 的 agent 本体亲自完成，不走外部子进程调模型。
2. **RSS description = 标题复读**：多数源 description 为空或就是标题，规则提取的"【要点】"产出标题复读——正是被用户否决的形态。正文必须真抓回来。
3. **pymupdf 页眉检查误报**：页眉区域命中 arXiv 论文长标题溢出到 margin，不是 Chrome 页眉 bug。缓解：overflow-wrap:break-word + 每类文章数上限。

## cron prompt 要点（已写入 fa8b11f3d382）

- 5步流程：跑脚本→读JSON→LLM精选→Chrome PDF→推送
- 质量红线：每篇真替读摘要(3句)、不超5篇、PDF无页眉页脚、发送前过 report-quality-gates 7项
- iLink 限流时等恢复整条发，禁拆碎
