#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""test-om2docx.py — 特定格式（信函/命令/纪要）E2E 读回断言

用法（python-docx 装在 hermes-agent venv）:
  python3 test-om2docx.py            # 跑全部断言，rc=0 全过 / rc=1 有失败
"""
import os
import re
import subprocess
import sys
import zipfile
from xml.etree import ElementTree as ET

HERE = os.path.dirname(os.path.abspath(__file__))
SKILL = os.path.dirname(HERE)
EXAMPLES = os.path.join(SKILL, "examples")
OUT = os.path.join(os.environ.get("TMPDIR", "/tmp"), "om2docx-e2e")
PY = sys.executable
OM = os.path.join(HERE, "om2docx.py")
W = "{http://schemas.openxmlformats.org/wordprocessingml/2006/main}"

os.makedirs(OUT, exist_ok=True)

results = []


def check(name, cond, detail=""):
    results.append((name, bool(cond), detail))
    print(("  ✓ " if cond else "  ✗ ") + name + (f"  [{detail}]" if detail and not cond else ""))


def build(md, docx):
    r = subprocess.run([PY, OM, os.path.join(EXAMPLES, md), "-o", os.path.join(OUT, docx)],
                       capture_output=True, text=True)
    assert r.returncode == 0, f"build {md} failed: {r.stderr}"
    return os.path.join(OUT, docx)


def doc_xml(docx):
    with zipfile.ZipFile(docx) as z:
        return ET.fromstring(z.read("word/document.xml"))


def sectPr(docx):
    return doc_xml(docx).find(f"{W}body/{W}sectPr")


def paras(docx):
    return doc_xml(docx).find(f"{W}body").findall(f"{W}p")


def para_info(p):
    """(文本, 对齐, 边框颜色列表, run 字体列表)"""
    text = "".join(t.text or "" for t in p.iter(f"{W}t"))
    jc = p.find(f"{W}pPr/{W}jc")
    align = jc.get(f"{W}val") if jc is not None else ""
    borders = []
    for b in p.iter(f"{W}pBdr"):
        for e in b:
            tag = e.tag.split("}")[1]
            borders.append((tag, e.get(f"{W}color"), e.get(f"{W}sz")))
    fonts = [r.get(f"{W}eastAsia") for r in p.iter(f"{W}rFonts")]
    return text, align, borders, fonts


# ───────────────────────── 信函格式 ─────────────────────────
print("== 信函格式（GB/T 9704-2012 10.1）==")
dx = build("letter-han.md", "letter.docx")
sp = sectPr(dx)
titlepg = sp.find(f"{W}titlePg")
check("首页不同（首页无页码）", titlepg is not None)
info = [para_info(p) for p in paras(dx)]
red_sz_seq = [sz for (t, a, b, f) in info for (kind, c, sz) in b if c == "FF0000"]
check("页首红色双线（上粗 sz=12 下细 sz=6）", "12" in red_sz_seq and "6" in red_sz_seq, str(red_sz_seq))
check("标志不带「文件」二字", all("文件" not in t for (t, a, b, f) in info if a == "center" and t and "函" not in t))
docno = [(t, a) for (t, a, b, f) in info if "人社函" in t]
check("发文字号右置（顶格居版心右边缘）", docno and docno[0][1] == "right", str(docno))
check("版记无印发行（信函版记仅抄送）", all("印发" not in t for (t, a, b, f) in info))
black_seps = [sz for (t, a, b, f) in info for (k, c, sz) in b if c == "000000"]
check("版记无黑色分隔细线", not black_seps, str(black_seps))
# footer 双线
with zipfile.ZipFile(dx) as z:
    foot = [n for n in z.namelist() if re.match(r"word/footer\d+\.xml", n)]
red_footer_lines = 0
for fn in foot:
    fx = ET.fromstring(z.open(fn).read()) if False else None
with zipfile.ZipFile(dx) as z:
    for fn in foot:
        fx = ET.fromstring(z.read(fn))
        for e in fx.iter(f"{W}pBdr"):
            for line in e:
                if line.get(f"{W}color") == "FF0000":
                    red_footer_lines += 1
check("页底红色双线挂 footer", red_footer_lines >= 4, f"{red_footer_lines} lines in {len(foot)} footers")

# ───────────────────────── 命令（令）格式 ─────────────────────────
print("== 命令（令）格式（GB/T 9704-2012 10.2）==")
dx = build("order-ling.md", "order.docx")
info = [para_info(p) for p in paras(dx)]
check("发文机关标志含「命令」", any("命令" in t and a == "center" for (t, a, b, f) in info))
orderno = [(t, a) for (t, a, b, f) in info if t.strip() == "第1号"]
check("令号居中编排", orderno and orderno[0][1] == "center", str(orderno))
red_doc_lines = [sz for (t, a, b, f) in info for (k, c, sz) in b if c == "FF0000"]
check("无红色分隔线（命令格式无红线）", not red_doc_lines, str(red_doc_lines))
signer = [(t, f) for (t, a, b, f) in info if "市长" in t and "签名" not in t]
check("签发人职务楷体右置", signer and "楷体" in " ".join(filter(None, signer[0][1])), str(signer))
check("签名章占位存在", any("（签名章）" in t for (t, a, b, f) in info))

# ───────────────────────── 纪要格式 ─────────────────────────
print("== 纪要格式（GB/T 9704-2012 10.3）==")
dx = build("minutes-jiyao.md", "minutes.docx")
info = [para_info(p) for p in paras(dx)]
check("纪要标志含「纪要」", any("纪要" in t and a == "center" for (t, a, b, f) in info))
attend = [(t, f) for (t, a, b, f) in info if t.startswith("出席")]
check("出席行黑体标签", attend and "黑体" in " ".join(filter(None, attend[0][1])), str(attend))
check("出席行含仿宋名单", attend and "仿宋" in " ".join(filter(None, attend[0][1])))
check("请假/列席行存在", any(t.startswith("请假") for (t, a, b, f) in info)
      and any(t.startswith("列席") for (t, a, b, f) in info))
red_doc_lines = [sz for (t, a, b, f) in info for (k, c, sz) in b if c == "FF0000"]
# 纪要标志本身红色不算线——边界线段落是 2pt 空段
sep_paras = [p for p in paras(dx)
             if p.find(f"{W}pBdr") is not None and not ("".join(t.text or "" for t in p.iter(f"{W}t"))).strip()]
red_sep = [1 for p in sep_paras for e in p.iter(f"{W}pBdr") for line in e if line.get(f"{W}color") == "FF0000"]
check("无红色分隔线（纪要 10.3 未规定红线）", not red_sep, str(red_sep))
check("无发文字号（纪要不编字号）", all("〔" not in t for (t, a, b, f) in info))
# 悬挂缩进：回行与冒号后首字对齐
att_p = [p for p in paras(dx) if ("".join(t.text or "" for t in p.iter(f"{W}t"))).startswith("出席")]
if att_p:
    ind = att_p[0].find(f"{W}pPr/{W}ind")
    check("出席行悬挂缩进（左空二字+回行对齐）",
          ind is not None and ind.get(f"{W}leftChars") == "200" and ind.get(f"{W}hangingChars") == "300",
          str(ind.attrib if ind is not None else None))
else:
    check("出席行悬挂缩进", False, "出席段落未找到")

# ───────────────────────── 通用红头回归（防特定格式改造破坏基线） ─────────────────────────
print("== 通用红头格式回归 ==")
gmd = os.path.join(OUT, "general.md")
open(gmd, "w", encoding="utf-8").write(
    "/omnimesh-Org ××市人民政府文件\n"
    "/omnimesh-DocNo ×政发〔2026〕12号\n\n"
    "# 关于印发《××市数字化转型行动方案》的通知\n\n"
    "/omnimesh-TO 各区县人民政府，市政府各部门：\n\n"
    "现将《××市数字化转型行动方案》印发给你们，请结合实际认真贯彻执行。\n\n"
    "/omnimesh-IA ××市人民政府\n"
    "/omnimesh-DoI 2026年11月19日\n"
    "/omnimesh-CC 抄送：市委各部门。\n"
    "/omnimesh-Issue ××市人民政府办公室 2026年11月19日印发\n")
r = subprocess.run([PY, OM, gmd, "-o", os.path.join(OUT, "general.docx")],
                   capture_output=True, text=True)
assert r.returncode == 0, f"build general failed: {r.stderr}"
dx = os.path.join(OUT, "general.docx")
info = [para_info(p) for p in paras(dx)]
gparas = paras(dx)
red_runs = [1 for p in gparas for c in p.iter(f"{W}color") if c.get(f"{W}val") == "FF0000"]
check("红头红字", bool(red_runs))
check("红头居中", any(a == "center" for (t, a, b, f) in info if "人民政府文件" in t))
docno = [(t, a) for (t, a, b, f) in info if "政发〔2026〕12号" in t]
check("发文字号居中（下行文）", docno and docno[0][1] == "center", str(docno))
red_doc_seps = [1 for p in gparas for e in p.iter(f"{W}pBdr") for line in e if line.get(f"{W}color") == "FF0000"]
check("红色分隔线在", len(red_doc_seps) == 1, str(len(red_doc_seps)))
black = [1 for p in gparas for e in p.iter(f"{W}pBdr") for line in e if line.get(f"{W}color") == "000000"]
check("版记细线在", len(black) >= 2, str(len(black)))
with zipfile.ZipFile(dx) as z:
    has_page = any(b"PAGE" in z.read(n) for n in z.namelist() if "footer" in n)
check("页码域在", has_page)
h1_fonts = [f for (t, a, b, f) in info if "行动方案》的通知" in t for f in f]
check("标题小标宋", "方正小标宋简体" in h1_fonts, str(h1_fonts))
check("主送存在", any(t.endswith("：") and "各区县" in t for (t, a, b, f) in info))
sp = sectPr(dx)
mar = sp.find(f"{W}pgMar")
check("上边距 3.7cm（2098 twips）", mar.get(f"{W}top") in ("2097", "2098"), mar.get(f"{W}top"))
check("左边距 2.8cm（1587 twips）", mar.get(f"{W}left") in ("1587", "1588"), mar.get(f"{W}left"))

# ───────────────────────── 汇总 ─────────────────────────
fails = [r for r in results if not r[1]]
print(f"\n总计 {len(results)} 项：✓ {len(results)-len(fails)}  ✗ {len(fails)}")
if fails:
    for n, _, d in fails:
        print(f"  FAIL: {n} {d}")
sys.exit(1 if fails else 0)
