---
name: pdf-scan-ocr-pipeline
description: Use when OCR-ing a scanned PDF with no text layer on macOS.
version: 1.2.0
platforms: [macos]
environments: []
metadata:
  hermes:
    unattended: ok
    tags: [ocr, pdf, scanned-book, research-ingest, apple-vision]
    related_skills: [deep-research-workflow, kanban-workspace-durability, research-methodology]
---

# PDF Scan OCR Pipeline（扫描版 PDF 全文 OCR）

> 实战验证（2026-08-25）：527 页纯图像扫描《社会研究方法》→ 10 分钟全书 OCR，中文印刷体近完美。
> 适用：把无文本层的扫描书/PDF 转成可检索、可精读、带页码锚点的 Markdown 语料。

## When to Use

- PDF 打开后 `page.get_text()` 返回空 / 0 字符（纯图像扫描，无文本层）
- 需要"深入学习"一本扫描书：OCR 成文本后才能精读、做笔记、提炼方法论
- 中文印刷体（也支持英文）扫描件批量转 Markdown

## 引擎选型（macOS 首选 ocrmac / Apple Vision）

| 引擎 | 实测 | 结论 |
|---|---|---|
| **ocrmac (Apple Vision)** | 6.2s/页，中文印刷体近完美，免 GPU/免下载模型 | ✅ **首选** |
| paddleocr 2.9.1 | `np.sctypes` 在 NumPy 2.0 被移除 → import 崩溃 | ❌ 环境冲突 |
| tesseract (homebrew) | `chi_sim+eng --psm 3` 200dpi 中文印刷体语义完整（实测 600-1400 字符/页），`xargs -P4` 或 multiprocessing 并行提速 | ✅ 已装时的稳妥备选 |
| **Swift Vision (swiftc 预编译)** | 免 Python 依赖直调 Vision；必须 `swiftc -O` 预编译成二进制再跑——`swift` 解释模式首跑现场编译，极易撞单步超时 | ✅ tesseract 缺中文包时的替代 |
| easyocr | 未装 | 备选 |

**判定无文本层**（先做，别盲目 OCR）：

```bash
python3 -c "
import fitz
doc = fitz.open('<file.pdf>')
print('pages:', doc.page_count)
for p in [10, 50, 100, 200]:
    t = doc[p].get_text().strip()
    print(p+1, len(t), 'chars', '(image-only)' if not t else '')
"
# 大文件 read_file 会拒（>50MB）；用 pymupdf 直接查，不要先尝试读
```

## 流水线（增量/断点续跑）

脚本已补齐: `scripts/ocr_book.py`（2026-09-07 实测 243 页中文书 ~3 分钟，0 错误页，含 ocrmac v1.0.1 三个坑的修复）。核心模式：

1. **断点续跑**：每页 OCR 完立即 append + 记录 `_state.json`，重启跳过已完成页。
2. **逐页渲染**：`page.get_pixmap(dpi=200)` → `ocrmac.OCR(...).recognize()`，按 bbox y 降序恢复阅读顺序。
3. **后台跑**：~80 pg/min，用 `terminal(background=True)`。
4. **输出页锚**：`<!-- pN -->` 供精读笔记回查；分章切分在精读阶段做（本脚本输出连续全文）。

前置（一次性，装进 Hermes venv，非系统 python——PEP 668 拦截系统 pip）：
```bash
~/.hermes/hermes-agent/venv/bin/python3 -m pip install ocrmac pymupdf
```

```bash
~/.hermes/hermes-agent/venv/bin/python3 scripts/ocr_book.py --pdf <书.pdf> --out <持久目录> --dpi 200
```

## 验收（不信自报）

```bash
# 页数全 + 无 OCR 错误标记 + 各章非空
python3 -c "import json;d=json.load(open('<out>/_state.json'));print(len(d),'/',527)"
grep -l 'OCR ERROR' <out>/*.md || echo 'none-ok'
wc -l <out>/*.md | sort -n   # 章体量健康（~30-50KB/章），异常小文件重点查
grep -c '<!-- p' <out>/<某章>.md   # 锚点完整性
```

## Pitfalls

1. **⚠️ 交付物禁 /tmp**：拼合全文/分章产物是后续精读/回查的原证，放 `/tmp` 会被系统清理（见 `kanban-workspace-durability`）——`--out` 与最终交付物一律指向 default_workdir 持久子目录。逐页中间产物可放 scratch/临时目录，但任务收尾前必须拼合落盘到持久层：kanban frozen 验收锚定的是持久层里的全文文件，中间目录被清理不算违规。
2. **先查文本层再 OCR**：有文本层的 PDF 直接 `get_text()` 即可，OCR 是浪费。无文本层才走本流水线。
3. **页码换算**：OCR `<!-- pN -->` 是 PDF 扫描页序，与书印刷页码常有固定偏移（本书约 +28-29），引用原书页码时需换算并在文档声明。
4. **conda 探针噪音**：ocrmac 触发 conda 环境探针可能打印无害报错，只要 `[N/M] pg/min` 进度在涨即正常，别误判失败。
5. **超大 PDF**：>50MB read_file 工具会拒，用 pymupdf；OCR 中途 dpi=200 足够（300 无显著增益但更慢）。
6. **并行 OCR 的空文件是写入占位**：多进程逐页写出时空 txt 常是刚创建还没写完的占位——判进度看「非空文件数」而非文件总数，别把空文件当失败页；单页最终仍为空再对该页升 dpi 重试，终验以页数全 + 无 OCR ERROR 为准。
7. **受限执行上下文先 1 页探针再批跑**：Vision OCR 依赖 ANE（Neural Engine），受限执行上下文可能拿不到导致产量为零——先对 1 页试跑确认有产出，产量为零换非受限终端跑整本，别对着几百页空转超时。
8. **OCR 文本进向量库前按段清洗**：CJK 字间空格压缩 + 乱码字符占比过滤 + 剔除盗版电子书 promo 行——乱码段以假语义污染检索排序，查询会命中乱码而非目标内容（细则见 kb-platform-deployment runbook 批量预处理节）。
9. **批量提取/OCR 的多进程脚本必带 `if __name__ == '__main__'` 保护**：macOS spawn 模式下每个子进程会重执行顶层代码——无保护的脚本递归自毁（症状：日志出现 N 组重复头 + semaphore 泄漏报错，产物为零）；顶层只放函数定义，进程池创建与入口逻辑全收进 main 守卫。
10. **多册批量 OCR 用册级分片，改 worker 数必须全员重启**：队列排序后按 `books[wid::N]` 切给独立 worker 进程，每 worker 串行跑整册（逐页渲染→OCR→拼接），每册完成即写记账文件并 flush——册是天然断点单元，页级并行收益低且复杂。N 是分片常量：热加 worker 会与旧 worker 重复处理同一册——改并发数必须先杀全部旧 worker → 改 N → 全量重启，记账读回过滤已完成册后损失为零。Vision 多进程实测近线性扩展（2→6 worker 合计速率约 3 倍，厚册 ~130 页时册级并行是唯一有效提速轴）；启动通道（terminal 后台/nohup）都可能被网关回收，重拉前先盘面对账把已产出未记账的册补进账本。清点存活 worker 别用 `pgrep -f` 裸数——它匹配完整命令行，`bash -c` 包装层与真实 worker 各算一条，虚高一倍易误判「旧 worker 没死透/在重复处理」；按脚本名精确匹配并排除 bash 包装后再定性。
