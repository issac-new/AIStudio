#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""om2docx.py — OM 标签 markdown → GB/T 9704-2012 国标版式 docx 转换器

用法（python-docx 装在 hermes-agent venv）:
  python3 om2docx.py 输入.md -o 输出.docx   # 需 pip install python-docx；--check 无需
  同上 --check  只解析打印结构，不生成文件

版式模式（GB/T 9704-2012 第10节三种特定格式，文件首个标签声明，默认通用红头）:
  /omnimesh-Layout letter               信函格式（红色双线上粗下细+下细上粗170mm、字号右置、首页无页码、版记仅抄送）
  /omnimesh-Layout order                命令（令）格式（标志含「命令/令」、令号居中、无红线、签发人职务+签名章占位）
  /omnimesh-Layout minutes             纪要格式（纪要标志、出席/请假/列席结构、无字号无红线）
特定格式专用标签:
  /omnimesh-OrderNo 第1号               令号（order 模式，标志下空二行居中）
  /omnimesh-SignerRole ××市市长          签发人职务（order 模式，成文日期上方右对齐，签名章为占位）
  /omnimesh-Attend 出席：李×、王×        出席名单（minutes 模式，黑体标签+仿宋名单，左空二字）
  /omnimesh-Leave 请假：赵×              请假名单（minutes 模式）
  /omnimesh-Present 列席：钱×、孙×       列席名单（minutes 模式）

输入语法（与本技能 references/gbt9704-layout.md 的 OM 标签表一致）:
  /omnimesh-Org ××市人民政府文件        红头发文机关（居中红色大字）
  /omnimesh-DocNo ×政发〔2026〕12号     发文字号（居中仿宋，其下画红色分隔线）
  /omnimesh-CopyNo 000001               份号（左顶格）
  /omnimesh-Sec 秘密★1年               密级和保密期限（左顶格黑体）
  /omnimesh-Urgency 特急                紧急程度（左顶格黑体）
  /omnimesh-Signer 张××                签发人（右空一字，姓名楷体；扩展标签）
  /omnimesh-TO 各区县人民政府：         主送机关（顶格仿宋）
  /omnimesh-Annex 附件：1.××办法       附件说明（左空二字）
  /omnimesh-IA ××市人民政府            发文机关署名（右对齐）
  /omnimesh-DoI 2026年11月12日          成文日期（右空四字）
  /omnimesh-Notes （联系人：李××）      附注（左空二字）
  /omnimesh-CC 抄送：各有关单位。       抄送机关（版记，四号仿宋，前置细线）
  /omnimesh-Issue ××市人民政府办公室 2026年11月12日印发   版记印发行（末尾细线）
  /omnimesh-PageBreak                  分页
  # 标题（二号小标宋居中）/ ## 一级（黑体）/ ### 二级（楷体）/ #### 三级（仿宋）
  其余行 = 正文段落（三号仿宋_GB2312，首行缩进2字，行距固定28磅，两端对齐）
  裸行「抄送：…」自动识别为 CC；以「印发」结尾的裸行识别为 Issue。

版式默认参数来自公文精灵 bundle 实测（证据见
~/.hermes/shared/research/20261112-gongwen-ai-reverse/evidence/gongwen-jingling-reverse.md），
与 GB/T 9704-2012 交叉验证。本机缺字体时 Word/WPS 自动替换（fallback 链见技能文）。
"""
import argparse
import re
import sys

try:
    from docx import Document
    from docx.enum.text import WD_ALIGN_PARAGRAPH, WD_BREAK, WD_TAB_ALIGNMENT
    from docx.shared import Pt, Cm, RGBColor
    from docx.oxml.ns import qn
    from docx.oxml import OxmlElement
    HAS_DOCX = True
except ImportError:  # --help/--check 无需 python-docx
    HAS_DOCX = False

F_XBSONG = "方正小标宋简体"
F_HEI = "黑体"
F_KAI = "楷体_GB2312"
F_FS = "仿宋_GB2312"
F_SONG = "宋体"

TAG_RE = re.compile(r"^\[?/?omnimesh-([A-Za-z]+)\]?\s*[:：]?\s*(.*)$")
CC_BARE_RE = re.compile(r"^(抄送|报|送|发)[：:]")


def set_run_font(run, name, size_pt, bold=False, color=None):
    run.font.name = name
    run.font.size = Pt(size_pt)
    run.font.bold = bold
    rPr = run._element.get_or_add_rPr()
    rPr.rFonts.set(qn("w:eastAsia"), name)
    if color:
        run.font.color.rgb = RGBColor.from_string(color)


def para(doc, align=None, line_pt=28, indent_chars=0, space_before=0, space_after=0):
    p = doc.add_paragraph()
    pf = p.paragraph_format
    if align is not None:
        pf.alignment = align
    pf.line_spacing = Pt(line_pt)
    pf.space_before = Pt(space_before)
    pf.space_after = Pt(space_after)
    if indent_chars:
        ind = p._p.get_or_add_pPr().get_or_add_ind()
        ind.set(qn("w:firstLineChars"), str(indent_chars * 100))
    return p


def _sep(doc, color, sz):
    p = doc.add_paragraph()
    pPr = p._p.get_or_add_pPr()
    bdr = OxmlElement("w:pBdr")
    bottom = OxmlElement("w:bottom")
    bottom.set(qn("w:val"), "single")
    bottom.set(qn("w:sz"), sz)
    bottom.set(qn("w:color"), color)
    bdr.append(bottom)
    pPr.append(bdr)
    r = p.add_run(" ")
    r.font.size = Pt(2)
    return p


def red_separator(doc):
    """发文字号下的红色分隔线（与版心等宽，约1.5磅）。"""
    return _sep(doc, "FF0000", "12")


def thin_separator(doc):
    """版记分隔细线。"""
    return _sep(doc, "000000", "6")


def _line_para(doc, color, sz, wide_mm=0):
    """一条边框线段落；wide_mm>0 时左右负缩进使线长超版心居中（信函双线 170mm）。"""
    p = doc.add_paragraph()
    if wide_mm:
        half = Cm(wide_mm / 2.0) - Cm(0.78)  # 版心宽15.6cm的一半；负值向外扩
        pf = p.paragraph_format
        pf.left_indent = -Cm(wide_mm / 2.0) + Cm(7.8)
        pf.right_indent = -Cm(wide_mm / 2.0) + Cm(7.8)
    pPr = p._p.get_or_add_pPr()
    bdr = OxmlElement("w:pBdr")
    bottom = OxmlElement("w:bottom")
    bottom.set(qn("w:val"), "single")
    bottom.set(qn("w:sz"), sz)
    bottom.set(qn("w:color"), color)
    bdr.append(bottom)
    pPr.append(bdr)
    r = p.add_run(" ")
    r.font.size = Pt(2)
    pf = p.paragraph_format
    pf.line_spacing = Pt(2)
    pf.space_before = Pt(0)
    pf.space_after = Pt(0)
    return p


def red_double_sep(doc, thick="top", wide_mm=170):
    """信函格式红色双线：thick='top' 上粗下细（页首线），'bottom' 上细下粗（页底线）。
    GB/T 9704-2012 10.1：线长均 170mm，居中（版心 156mm，左右各外扩 7mm）。"""
    sz_thick, sz_thin = "12", "6"
    first, second = (sz_thick, sz_thin) if thick == "top" else (sz_thin, sz_thick)
    _line_para(doc, "FF0000", first, wide_mm)
    _line_para(doc, "FF0000", second, wide_mm)


def parse(md_text):
    """逐块解析。element = (kind, text)；kind ∈ om:<Tag> | h1..h4 | p。
    空行分段：段内多行合并为一段（软换行按一行处理）。"""
    elements = []
    buf = []

    def flush():
        if buf:
            elements.append(("p", "".join(buf)))
            buf.clear()

    for raw in md_text.splitlines():
        line = raw.strip()
        if not line:
            flush()
            continue
        m = TAG_RE.match(line)
        if m:
            flush()
            elements.append(("om:" + m.group(1), m.group(2).strip()))
            continue
        if line.startswith("####"):
            kind = "h4"; text = line.lstrip("#").strip()
        elif line.startswith("###"):
            kind = "h3"; text = line.lstrip("#").strip()
        elif line.startswith("##"):
            kind = "h2"; text = line.lstrip("#").strip()
        elif line.startswith("#"):
            kind = "h1"; text = line.lstrip("#").strip()
        else:
            if CC_BARE_RE.match(line):
                flush()
                elements.append(("om:CC", line))
                continue
            if line.endswith("印发") and len(line) > 6:
                flush()
                elements.append(("om:Issue", line))
                continue
            buf.append(line)
            continue
        flush()
        elements.append((kind, text))
    flush()
    return elements


def build(elements, out_path):
    doc = Document()
    sec = doc.sections[0]
    sec.page_width, sec.page_height = Cm(21.0), Cm(29.7)
    sec.top_margin, sec.bottom_margin = Cm(3.7), Cm(3.5)
    sec.left_margin, sec.right_margin = Cm(2.8), Cm(2.6)

    # 版式模式（GB/T 9704-2012 第10节）：letter 信函 / order 命令(令) / minutes 纪要；默认通用红头
    mode = "general"
    for kind, text in elements:
        if kind == "om:Layout":
            mode = text.strip().lower()
            break
    if mode not in ("letter", "order", "minutes"):
        mode = "general"

    if mode == "letter":
        # 信函：首页不显示页码（首页页脚留空）；页底双线挂在偶/奇页脚顶部
        sec.different_first_page_header_footer = True
        try:
            from docx.enum.text import WD_BREAK
        except ImportError:
            pass

    in_banji = False  # 进入版记区后 CC/Issue 连续渲染，首条前置细线、Issue 后补细线

    def render_head(tag, val):
        if tag == "CopyNo":
            p = para(doc, WD_ALIGN_PARAGRAPH.LEFT, space_before=14 if mode == "letter" else 6)
            set_run_font(p.add_run(val), F_FS, 16)
        elif tag in ("Sec", "Urgency"):
            p = para(doc, WD_ALIGN_PARAGRAPH.LEFT)
            set_run_font(p.add_run(val), F_HEI, 16)
        elif tag == "Org":
            sb = {"general": 18, "letter": 0, "order": 0, "minutes": 24}[mode]
            p = para(doc, WD_ALIGN_PARAGRAPH.CENTER, space_before=sb, space_after=6)
            set_run_font(p.add_run(val), F_XBSONG, 26 if mode != "letter" else 24, bold=True, color="FF0000")
            if mode == "letter":
                # 标志下 4mm 红色双线（上粗下细），份号/密级/急度/字号排在其下
                red_double_sep(doc, thick="top")
        elif tag == "DocNo":
            if mode == "letter":
                # 10.1：发文字号顶格居版心右边缘，在第一条红色双线下
                p = para(doc, WD_ALIGN_PARAGRAPH.RIGHT, space_before=14, space_after=12)
                set_run_font(p.add_run(val), F_FS, 16)
            else:
                pending_docno[0] = val  # 缓冲：遇签发人则合成同行（GB/T 9704 7.2.4 上行文），否则居中
        elif tag == "Signer":
            # 上行文：发文字号居左空一字，与最后一个签发人同行；签发人居右空一字
            p = para(doc, WD_ALIGN_PARAGRAPH.LEFT, space_before=12, space_after=6)
            p.paragraph_format.tab_stops.add_tab_stop(Cm(15.6), WD_TAB_ALIGNMENT.RIGHT)
            ind = p._p.get_or_add_pPr().get_or_add_ind()
            ind.set(qn("w:firstLineChars"), "100")
            if pending_docno[0]:
                set_run_font(p.add_run(pending_docno[0]), F_FS, 16)
                p.add_run("\t")
                pending_docno[0] = None
            set_run_font(p.add_run("签发人："), F_FS, 16)
            set_run_font(p.add_run(val), F_KAI, 16)
            red_separator(doc)

    def render_body(tag, val):
        if tag == "OrderNo":
            # 命令（令）格式：发文机关标志下空二行居中编排令号（10.2）
            p = para(doc, WD_ALIGN_PARAGRAPH.CENTER, space_before=44, space_after=44)
            set_run_font(p.add_run(val), F_FS, 16)
        elif tag == "SignerRole":
            # 命令（令）：签发人职务+签名章占位（7.3.5.3），成文日期上方右对齐
            p = para(doc, WD_ALIGN_PARAGRAPH.RIGHT, space_before=28, space_after=4)
            set_run_font(p.add_run(val), F_KAI, 16)
            p2 = para(doc, WD_ALIGN_PARAGRAPH.RIGHT, space_after=4)
            set_run_font(p2.add_run("（签名章）"), F_FS, 16)
        elif tag in ("Attend", "Leave", "Present"):
            # 纪要格式（10.3）：正文或附件说明下空一行，左空二字；标签 3 号黑体，名单 3 号仿宋
            label = {"Attend": "出席", "Leave": "请假", "Present": "列席"}[tag]
            names = val
            if "：" in val or ":" in val:
                head_, _, names = val.replace(":", "：").partition("：")
            p = para(doc, WD_ALIGN_PARAGRAPH.LEFT, space_before=14)
            ind = p._p.get_or_add_pPr().get_or_add_ind()
            ind.set(qn("w:leftChars"), "200")
            ind.set(qn("w:hangingChars"), "300")
            set_run_font(p.add_run(label + "："), F_HEI, 16)
            set_run_font(p.add_run(names.strip()), F_FS, 16)
        elif tag == "TO":
            p = para(doc, WD_ALIGN_PARAGRAPH.LEFT, space_before=12)
            set_run_font(p.add_run(val), F_FS, 16)
        elif tag == "Annex":
            p = para(doc, WD_ALIGN_PARAGRAPH.LEFT, indent_chars=2, space_before=12)
            set_run_font(p.add_run(val), F_FS, 16)
        elif tag == "IA":
            p = para(doc, WD_ALIGN_PARAGRAPH.RIGHT, space_before=16, space_after=6)
            set_run_font(p.add_run(val), F_FS, 16)
        elif tag == "DoI":
            p = para(doc, WD_ALIGN_PARAGRAPH.RIGHT)
            p.paragraph_format.right_indent = Pt(64)  # 右空四字
            set_run_font(p.add_run(val), F_FS, 16)
        elif tag == "Notes":
            p = para(doc, WD_ALIGN_PARAGRAPH.LEFT, indent_chars=2, space_before=12)
            set_run_font(p.add_run(val), F_FS, 16)
        elif tag == "PageBreak":
            p = doc.add_paragraph()
            p.add_run().add_break(WD_BREAK.PAGE)

    pending_docno = [None]  # [值]；遇 Signer 合成同行，否则在版头结束前冲刷为居中
    HEAD_TAGS = {"CopyNo", "Sec", "Urgency", "Org", "DocNo", "Signer"}

    def flush_docno():
        if pending_docno[0]:
            p = para(doc, WD_ALIGN_PARAGRAPH.CENTER, space_before=12, space_after=6)
            set_run_font(p.add_run(pending_docno[0]), F_FS, 16)
            red_separator(doc)
            pending_docno[0] = None

    for kind, text in elements:
        if not (kind.startswith("om:") and kind[3:] in HEAD_TAGS):
            flush_docno()  # 版头结束（下行文无签发人）：字号居中+红线
        if kind.startswith("om:"):
            tag, val = kind[3:], text
            if tag in ("CopyNo", "Sec", "Urgency", "Org", "DocNo", "Signer"):
                render_head(tag, val)
            elif tag == "Layout":
                continue  # 版式声明已消费
            elif tag == "CC":
                if not in_banji and mode != "letter":
                    thin_separator(doc)
                    in_banji = True
                p = para(doc, WD_ALIGN_PARAGRAPH.LEFT, line_pt=22)
                set_run_font(p.add_run(val), F_FS, 14)
            elif tag == "Issue":
                if mode == "letter":
                    continue  # 10.1 信函版记不加印发机关和印发日期
                p = para(doc, WD_ALIGN_PARAGRAPH.LEFT, line_pt=22)
                set_run_font(p.add_run(val), F_FS, 14)
                thin_separator(doc)
            else:
                render_body(tag, val)
            continue
        if kind == "h1":
            p = para(doc, WD_ALIGN_PARAGRAPH.CENTER, space_before=24, space_after=12)
            set_run_font(p.add_run(text), F_XBSONG, 22)
        elif kind == "h2":
            p = para(doc, WD_ALIGN_PARAGRAPH.LEFT, indent_chars=2, space_before=6)
            set_run_font(p.add_run(text), F_HEI, 16)
        elif kind == "h3":
            p = para(doc, WD_ALIGN_PARAGRAPH.LEFT, indent_chars=2, space_before=6)
            set_run_font(p.add_run(text), F_KAI, 16)
        elif kind == "h4":
            p = para(doc, WD_ALIGN_PARAGRAPH.LEFT, indent_chars=2, space_before=6)
            set_run_font(p.add_run(text), F_FS, 16)
        else:
            p = para(doc, WD_ALIGN_PARAGRAPH.JUSTIFY, indent_chars=2)
            set_run_font(p.add_run(text), F_FS, 16)

    add_page_numbers(doc, mode)
    if mode == "letter":
        _letter_bottom_double_rule(sec)
    doc.save(out_path)


def _letter_bottom_double_rule(sec):
    """信函页底红色双线（上细下粗，10.1：距下页边 20mm）。
    排布：页码段在上（约距页边 28mm），双线两段追加其后（约 20mm）；Word 打印预览微调。"""
    try:
        sec.footer_distance = Cm(0.75)
    except Exception:
        pass

    def _rule(p, sz):
        pPr = p._p.get_or_add_pPr()
        bdr = OxmlElement("w:pBdr")
        bottom = OxmlElement("w:bottom")
        bottom.set(qn("w:val"), "single")
        bottom.set(qn("w:sz"), sz)
        bottom.set(qn("w:color"), "FF0000")
        bdr.append(bottom)
        pPr.append(bdr)
        r = p.add_run(" ")
        r.font.size = Pt(2)
        p.paragraph_format.line_spacing = Pt(2)

    _rule(sec.footer.add_paragraph(), "6")   # 上细
    _rule(sec.footer.add_paragraph(), "12")  # 下粗
    try:
        _rule(sec.even_page_footer.add_paragraph(), "6")
        _rule(sec.even_page_footer.add_paragraph(), "12")
    except (AttributeError, NotImplementedError):
        pass


def add_page_numbers(doc, mode="general"):
    """页码：宋体四号「— N —」，奇数页右空一字、偶数页左空一字。
    信函格式首页不显示页码（different_first_page + 首页页脚留空）。"""
    sec = doc.sections[0]
    settings = doc.settings.element
    if settings.find(qn("w:evenAndOddHeaders")) is None:
        settings.append(OxmlElement("w:evenAndOddHeaders"))

    def make_footer(footer, align):
        p = footer.paragraphs[0] if footer.paragraphs else footer.add_paragraph()
        p.paragraph_format.alignment = align
        r1 = p.add_run("— ")
        set_run_font(r1, F_SONG, 14)
        r = p.add_run()
        set_run_font(r, F_SONG, 14)
        fld1 = OxmlElement("w:fldChar"); fld1.set(qn("w:fldCharType"), "begin")
        instr = OxmlElement("w:instrText"); instr.set(qn("xml:space"), "preserve"); instr.text = "PAGE"
        fld2 = OxmlElement("w:fldChar"); fld2.set(qn("w:fldCharType"), "end")
        r._element.append(fld1); r._element.append(instr); r._element.append(fld2)
        r2 = p.add_run(" —")
        set_run_font(r2, F_SONG, 14)

    make_footer(sec.footer, WD_ALIGN_PARAGRAPH.RIGHT)
    try:
        make_footer(sec.even_page_footer, WD_ALIGN_PARAGRAPH.LEFT)
    except (AttributeError, NotImplementedError):
        pass  # 旧版 python-docx：退化为统一右置页码
    if mode == "letter":
        try:
            fp = sec.first_page_footer
            # 首页页脚留空（10.1：首页不显示页码）
            for p in list(fp.paragraphs):
                p.clear() if hasattr(p, "clear") else None
            if not fp.paragraphs:
                fp.add_paragraph("")
        except (AttributeError, NotImplementedError):
            pass


def main():
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("input")
    ap.add_argument("-o", "--output", default=None)
    ap.add_argument("--check", action="store_true", help="只解析打印结构")
    args = ap.parse_args()
    md = open(args.input, encoding="utf-8").read()
    elements = parse(md)
    if args.check:
        for k, t in elements:
            print(f"{k:14s} | {t[:60]}")
        print(f"total elements: {len(elements)}")
        return 0
    if not HAS_DOCX:
        sys.exit("缺依赖 python-docx（仅生成 docx 需要）：pip install python-docx 后重试；--check 无需该依赖")
    out = args.output or re.sub(r"\.md$", "", args.input) + ".docx"
    build(elements, out)
    print(f"OK -> {out} ({len(elements)} elements)")
    return 0


if __name__ == "__main__":
    sys.exit(main())
