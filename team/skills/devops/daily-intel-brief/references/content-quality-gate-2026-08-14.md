# 内容质量门禁 — 样子货事故复盘（2026-08-14）

## 事故经过
用户连续两天反馈内参"什么实质内容都没有，就一个不知所云的标题"。

## 根因（三层）
1. **数据源错误**：脚本只读了 articles JSON 的 `snippet`（搜狗搜索摘要~80字）或 `title`，没读 enriched JSON 的 `content`（真正文）
2. **嵌套结构没展开**：enriched JSON = `list[公众号] → articles[] → 每篇含 content`。脚本只遍历了第一层 list，没展开 articles 数组
3. **行动清单硬编码**：脚本第260-267行有死模板（"重新评估AI推理预算/AI内容合规自查/启动PQC迁移/监控竞品定价"），和当日文章完全无关

## 修复（手动重新生成8.14内参验证通过）

### 1. 正确展开嵌套结构
```python
all_articles = []
for item in data:  # data = json.load(enriched)
    account = item.get('account', '')
    for art in item.get('articles', []):
        all_articles.append({**art, 'account': account})
articles = [a for a in all_articles if a.get('content') and len(a['content']) > 200]
```

### 2. 正文摘要提取（非snippet）
```python
clean = re.sub(r'<[^>]+>', '', content)  # 去html标签
clean = re.sub(r'\s+', ' ', clean).strip()
sentences = re.split(r'[。！？\n]', clean[:600])
summary = '。'.join([s.strip() for s in sentences[:4] if len(s.strip()) > 15]) + '。'
```

### 3. 动态行动清单（基于标题关键词）
```python
points = []
if any('DeepSeek' in t for t in titles): points.append("DeepSeek动态：...")
if any('大模型' in t for t in titles): points.append("大模型格局：...")
# 都不匹配时宁可不写，也不用死模板
```

## 机械检查点（生成内参后必须通过）
- [ ] 正文提取率 > 40%（has_content / total > 0.4）
- [ ] 每篇摘要 > 80字 + 有句号（snippet通常<80字无句号）
- [ ] 行动清单不含硬编码死模板关键词（PQC/预算/合规自查等）
- [ ] PDF无页眉日期+页脚路径（--no-pdf-header-footer）

## 复发预警
这是**第二次**同类事故。第一次在更早的会话中用户已说"日报不要标题总结这种样子货"并写入了红线。但因为只是"红线描述"没有"机械检查点"，脚本层面没有强制执行。这次修复的核心教训：**用户红线必须有对应的机械验证（grep/assert/检查点），不能只靠"自觉"**。
