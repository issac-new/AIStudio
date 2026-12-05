# 双通道抓取配方 — 搜狗移动端 + Bing HTML

## 触发条件

`daily_intel_report.py` 的 `main()` 只读 `batch_all.json` + `wechat_daily/articles_{TODAY}.json`，不主动抓取。当这两个文件不存在或为空时，必须手动跑以下抓取步骤，否则报告为 0 篇空壳。

## 通道 A：搜狗移动端（首选，质量高但封禁早）

### 已验证参数
- **URL**: `https://m.sogou.com/web/searchList.jsp?keyword=<query>&page=1`
- **UA**: `Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 ...) Mobile/15E148 Safari/604.1`
- **query**: `site:mp.weixin.qq.com <公众号名>`
- **间隔**: 12s/账号
- **封禁阈值**: ~5 个账号后触发 `antispider`（实测 2026-08-14）
- **封禁信号**: HTML 含 `antispider` / `用户您好` / `验证码`

### 正则提取（实测可用）
```python
for m in re.finditer(
    r'href="\./id=[^"]*?&amp;url=([^&"]+)[^"]*"[^>]*>(.*?)</a>', html, re.S
):
    real_url = urllib.parse.unquote(m.group(1))
    if "mp.weixin.qq.com/s?" not in real_url:
        continue
    real_url = re.sub(r'&qbExtraParams.*$', '', real_url)
    real_url = re.sub(r'&scene=.*$', '', real_url)
    real_url = html.unescape(real_url)
    title = html.unescape(re.sub(r"<[^>]+>", "", m.group(2))).strip()
```

### 质量过滤
搜狗返回的标题含大量旧文/招聘广告，过滤关键词：
`['招租', '招聘', '招生', '缺人', '实习', '文明实践', '周刊第', '真题', '校园招聘', '江景办公']`

## 通道 B：Bing HTML（补充，搜狗被封后兜底）

### 已验证参数
- **URL**: `https://www.bing.com/search?q=<query>`
- **UA**: `Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) ... Chrome/120`
- **query 模式**: `site:mp.weixin.qq.com <关键词>` 或 `site:36kr.com AI 2026` / `site:ithome.com AI 大模型`
- **不限流**（实测连续 6 个查询 0 封禁）
- **返回量**: ~45-50 篇/6 查询

### 正则提取（实测可用 — Bing 结果在 `<h2><a>` 中）
```python
for m in re.finditer(
    r'<h2[^>]*><a[^>]*href="(https?://[^"]+)"[^>]*>(.*?)</a>', raw, re.S
):
    link = html.unescape(m.group(1))
    title = html.unescape(re.sub(r"<[^>]+>", "", m.group(2))).strip()
    if 'bing.com' in link or 'microsoft.com' in link:
        continue
```

### 来源识别（从 URL 域名映射 account 字段）
- `mp.weixin` → 微信公众号
- `36kr.com` → 36氪
- `ithome.com` → IT之家
- `cnbeta.com` → cnBeta
- `zhihu.com` → 知乎
- `csdn.net` → CSDN
- 其他 → 科技媒体

## 合并写入

两个通道的结果都写入 `wechat_daily/articles_{TODAY}.json`，格式：
```json
[
  {"account": "机器之心", "articles": [...], "error": null},
  {"account": "Bing补充", "articles": [...], "error": null}
]
```
`daily_intel_report.py` 的 `collect_today_articles()` 会自动读取此文件（source 字段标 `fresh`）。

## 重跑报告（手动补跑完整流程）

```bash
cd ~/hermes-docker-sandbox/workspace/<nightly-loop-repo>

# 1. 确认数据文件非空
python3 -c "import json; d=json.load(open('wechat_daily/articles_$(date +%F).json')); print(sum(len(a.get('articles',[])) for a in d), 'articles')"

# 2. 生成报告（读数据文件 → md → html → PDF）
python3 scripts/daily_intel_report.py

# 3. 手动确认微信送达（不信任脚本内 subprocess 静默成功）
hermes send -t weixin "【每日技术情报内参 · $(date +%F)】<摘要>"
sleep 5  # iLink cooldown 防护
hermes send -t weixin "MEDIA:reports/daily_intel_$(date +%F).pdf"
```

## 现有辅助脚本

- `scripts/fetch_today_focused.py` — 搜狗通道 A 的独立封装（8 账号 × 12s，第5个触发 antispider 自动停止）
- `scripts/fetch_bing_supplement.py` — Bing 通道 B 的独立封装（6 查询，合并到同一 articles 文件）

## 根因修复建议（未实施）

`daily_intel_report.py` 的 `main()` 应在 `collect_today_articles()` 返回 0 篇时自动调用 `fetch_account_articles()`。当前未接入——每次手动补跑需先跑抓取脚本。cron 每晚 22:00 跑时若数据文件不存在，静默产出空 PDF 并推送空报告给微信。
