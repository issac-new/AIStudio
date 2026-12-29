#!/usr/bin/env python3
"""机械验数组件台账：逐域「表头声明条数 vs 实数行」+ 全表合计。

用法: python3 verify-ledger-counts.py <台账md路径>
退出码: 0=全对, 1=有 MISMATCH

过滤口径（踩坑固化为规则）：
- 表头行/分隔行按「首格精确匹配」判定（'组件'/'--' 前缀/空），
  禁按内容关键词过滤——数据行首格可含「基线锚」等词，按关键词滤会把数据行误滤掉，
  造成「实数远小于声明」的假 MISMATCH。
- 域边界以 `### 3.x` 三级标题划分；遇任何 `### ` 即重置当前域
  （不以 `## ` 二级标题为准——同一二级节内可有多个域表）。
"""
import re
import sys

path = sys.argv[1] if len(sys.argv) > 1 else "tech-components-ledger.md"
lines = open(path).read().split("\n")
cur = None
declared = {}
actual = {}
for ln in lines:
    m = re.match(r"### 3\.(\d) .*?（(\d+) 条", ln)
    if m:
        cur = m.group(1)
        declared[cur] = int(m.group(2))
        actual[cur] = 0
    elif ln.startswith("### "):
        cur = None
    elif cur and re.match(r"^\|", ln):
        first = ln.split("|")[1].strip() if len(ln.split("|")) > 1 else ""
        if first in ("组件", "") or first.startswith("--"):
            continue
        actual[cur] += 1

bad = 0
for k in sorted(declared):
    ok = declared[k] == actual[k]
    bad += 0 if ok else 1
    print(f"3.{k}: 声明{declared[k]} 实数{actual[k]} {'OK' if ok else 'MISMATCH'}")
tot_d = sum(declared.values())
tot_a = sum(actual.values())
ok = tot_d == tot_a
bad += 0 if ok else 1
print(f"合计: 声明{tot_d} 实数{tot_a} {'OK' if ok else 'MISMATCH'}")
sys.exit(1 if bad else 0)
