#!/usr/bin/env python3
"""公文体检 linter —— gongwen-bifa 技能的机械首查，只查可机械判定的规则。

用法：
    python3 gongwen-lint.py <文件...>        # 检查文件
    python3 gongwen-lint.py < 文本           # 从 stdin 读
    python3 gongwen-lint.py --json <文件>    # 结构化输出
    python3 gongwen-lint.py --max-chars 25 f # 指令步骤用 25 字上限
    python3 gongwen-lint.py --baseline 12 f  # 存量文档：容忍 12 处硬违规
    python3 gongwen-lint.py --disable semicolon,vague-word f
    python3 gongwen-lint.py --selftest       # 自检
    python3 gongwen-lint.py --list-rules     # 列出规则与严重度

硬违规超过 --baseline（默认 0）时退出码 1；建议类只报告，永不导致失败。
它**永远不挑情态**（可能 / 疑似 / 通常 / 尚未确认）：置信度是内容，不是风格。
自检断言：「请求可能已失败。初步排查怀疑与连接池耗尽，尚未确认。」必须干净。

规则设计受 ASD-STE100 规则类别与两个中文适配仓（均 MIT）启发：
timwhitez/asd-ste100-zh-skill、lemonhall/asd-ste100-skill-zh（ste-lint-zh.py 的
代码遮蔽 / 表格分格 / 同义组后缀防误报架构）。本脚本为 gongwen-bifa 场景另写，
黑名单与阈值合一收敛于该技能 SKILL.md。仅标准库，Python 3.8+。
"""

from __future__ import annotations

import argparse
import io
import json
import re
import sys
from dataclasses import dataclass
from typing import Dict, Iterable, List, Optional, Sequence, Tuple

HARD = "hard"
ADVISORY = "advisory"

RULE_SEVERITY: Dict[str, str] = {
    "empty-phrase": HARD,        # 套话接头词
    "nominalization": HARD,      # 虚动词 + 动作名词
    "hype-word": HARD,           # 黑话 / 营销形容词
    "gongwen-cliche": HARD,      # 公文空话黑名单句
    "synonym-rotation": HARD,    # 同义轮换（一词一义）
    "long-sentence": HARD,       # 句长超上限（默认 40 字）
    "sublimation": HARD,         # 升华句式
    "parallel-trigger": HARD,    # 三连排比触发词
    "double-negative": HARD,     # 双重否定
    "cond-mismatch": HARD,       # 充分必要混搭病句（只要…才 / 只有…就）
    "exclaim": HARD,             # 感叹号（语气平静）
    "passive-voice": ADVISORY,   # 被字句（施事未知/无关时合法）
    "vague-word": ADVISORY,      # 含糊限定（"必要时"可能是真条件，人工判断）
    "compound-aspect": ADVISORY, # 已经…了 / 正在…中（承载当前相关性时保留）
    "semicolon": ADVISORY,       # 指令句分号串联要拆；并列小标题分号是公文合法格式
    "dash-join": ADVISORY,       # 破折号密度（每千字 ≤2 处）
    "halfwidth-punct": ADVISORY, # 中文句中半角标点
    "bold-density": ADVISORY,    # 加粗每段 ≤1 处（表头与定义行除外）
}

RULE_ORDER = list(RULE_SEVERITY)

CJK_RE = re.compile(r"[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]")
TOKEN_RE = re.compile(r"[A-Za-z0-9_]+")
SENT_END_RE = re.compile(r"[。！？!?]+")
MASK_RE = re.compile(r"`[^`\n]*`|https?://\S+|\[[^\]]*\]\([^)]*\)")
LIST_MARK_RE = re.compile(r"^(\s*(?:#{1,6}|[-*+]|\d{1,3}[.)]|>)\s+)")
BOLD_RE = re.compile(r"\*\*[^*\n]+\*\*")

# 套话接头词：删掉之后句子信息量不变。
EMPTY_PHRASES = (
    "需要注意的是", "值得注意的是", "值得一提的是", "众所周知", "不难看出",
    "不言而喻", "在一定程度上", "某种意义上", "从某种角度", "综上所述",
    "显而易见", "毋庸置疑", "总的来说", "可以说",
)

# 黑话 / 营销词：宣称质量而不给证据。换成具体事实或测量值。
HYPE_WORDS = (
    "赋能", "抓手", "闭环", "颗粒度", "心智", "对齐", "沉淀",
    "无缝", "强大", "极致", "丝滑", "一站式", "全方位", "颠覆",
    "领先", "顶级", "沉浸式", "革命性", "独创", "完美", "极速",
    "超强", "降维打击", "黑科技",
)

# 公文空话黑名单句（SKILL.md 空话黑名单表中可机械命中的条目）。
GONGWEN_CLICHES = (
    "高度重视", "深入贯彻落实", "大力加强", "精心组织", "周密安排",
    "取得阶段性成果", "正在推进中", "进一步推进", "效果明显", "本文将介绍",
)

# 虚动词 + 动作名词：改成单个动词（对象 + 结论）。
NOMINALIZATION_RE = re.compile(
    r"(进行|作出|加以|予以|给予|开展)(一[下个次些])?"
    r"[^，。！？；、\s]{0,6}?"
    r"(分析|检查|处理|优化|验证|评估|讨论|说明|调整|改造|升级|计算|统计|测试|"
    r"梳理|比对|排查|确认|审核|复盘|治理|维护|修复|部署|设计|规划|调研|探索|"
    r"实践|尝试|研究|整改|落实)"
)

SUBLIMATION_RE = re.compile(r"(这提醒我们|这提醒了|这意味着|这正是|由此可见)")
PARALLEL_RE = re.compile(r"(不仅[^。！？；]{0,24}而且|既[^。！？；]{0,16}又[^。！？；]{0,16}还|不只是[^。！？；]{0,20}更是)")
DOUBLE_NEG_RE = re.compile(r"(不是不|并非不|不是没有|并非没有|不能不|未尝不)")
# 充分必要混搭：只有 A 才 B（必要）、只要 A 就 B（充分）；交叉配对是病句。
COND_MISMATCH_RE = re.compile(r"(只要[^。！？；，]{0,20}才|只有[^。！？；，]{0,20}就)")
EXCLAIM_RE = re.compile(r"[！!]")
PASSIVE_RE = re.compile(r"被[^，。！？；\s]{0,6}")
COMPOUND_ASPECT_RE = re.compile(r"(已经[^，。！？；]{0,10}[了过]|正在[^，。！？；]{0,8}[中着])")
VAGUE_RE = re.compile(r"(相关|有关|若干|一些|适当|酌情|必要时|大致|差不多|一定程度)")
HALFWIDTH_RE = re.compile(r"(?<=[\u4e00-\u9fff])[,;:!?](?=[\u4e00-\u9fff])")
SEMICOLON_RE = re.compile(r"[；;]")
DASH_RE = re.compile(r"——")

# 同义轮换：同一篇里同组出现两个以上成员即视为轮换（同文档范围，跨行统计）。
SYNONYM_GROUPS: Tuple[Tuple[str, ...], ...] = (
    ("用户", "客户", "使用者", "终端用户"),
    ("删除", "移除", "清除", "删掉"),
    ("检查", "校验", "核对", "核查"),
    ("创建", "新建", "建立"),
    ("错误", "异常", "故障"),
    ("配置", "设置", "设定"),
    ("显示", "展示", "呈现"),
    ("修改", "更改", "变更"),
    ("保存", "存储"),
    ("运行", "执行"),
)

# 中文没有词边界，挡掉"看起来像、其实是别的词"的后缀：
# 客户端不是客户，用户名不是用户，检查点不是检查，运行时不是运行……
SYNONYM_BLOCKED_SUFFIX: Dict[str, Tuple[str, ...]] = {
    "用户": ("名",),
    "客户": ("端",),
    "检查": ("点",),
    "创建": ("时间",),
    "生成": ("式",),
    "显示": ("器",),
    "运行": ("时",),
    "错误": ("码",),
    "配置": ("文件",),
}


def member_occurrences(text: str, member: str) -> List[int]:
    """找出 member 在 text 里真正算数的位置，跳过被后缀挡掉的假命中。"""
    blocked = SYNONYM_BLOCKED_SUFFIX.get(member, ())
    positions: List[int] = []
    start = 0
    while True:
        index = text.find(member, start)
        if index < 0:
            break
        tail = text[index + len(member):]
        if not any(tail.startswith(suffix) for suffix in blocked):
            positions.append(index)
        start = index + len(member)
    return positions


@dataclass
class Options:
    max_chars: int = 40
    baseline: int = 0
    disabled: frozenset = frozenset()


@dataclass
class Finding:
    path: str
    line: int
    col: int
    rule: str
    severity: str
    message: str
    match: str

    def as_dict(self) -> dict:
        return {
            "path": self.path, "line": self.line, "col": self.col,
            "rule": self.rule, "severity": self.severity,
            "message": self.message, "match": self.match,
        }

    def render(self) -> str:
        return f"{self.path}:{self.line}:{self.col} {self.rule}: {self.message} [{self.match}]"


def count_chars(text: str) -> int:
    """长度口径：一个汉字算 1，一段连续的拉丁字母 / 数字算 1。"""
    return len(CJK_RE.findall(text)) + len(TOKEN_RE.findall(text))


def mask_line(line: str) -> str:
    """把行内代码、URL、markdown 链接替换成等长空格——代码不是散文，不参与检查。"""
    chars = list(line)
    for match in MASK_RE.finditer(line):
        for index in range(match.start(), match.end()):
            chars[index] = " "
    return "".join(chars)


def split_cells(line: str) -> List[Tuple[int, str]]:
    """按 markdown 表格竖线切段，保留每段在原行里的起始列。"""
    cells: List[Tuple[int, str]] = []
    start = 0
    for index, char in enumerate(line):
        if char == "|":
            cells.append((start, line[start:index]))
            start = index + 1
    cells.append((start, line[start:]))
    return cells


def iter_sentences(text: str, base: int) -> Iterable[Tuple[int, str]]:
    """按句末标点切句；分号留在句内，好让 semicolon 规则看得见它。"""
    start = 0
    for match in SENT_END_RE.finditer(text):
        end = match.end()
        yield base + start, text[start:end]
        start = end
    if text[start:].strip():
        yield base + start, text[start:]


def sentence_findings(
    sentence: str, offset: int, line_no: int, path: str, opts: Options
) -> List[Finding]:
    findings: List[Finding] = []
    stripped = sentence.strip()
    if not stripped:
        return findings

    def add(rule: str, message: str, match_text: str, rel: int) -> None:
        if rule in opts.disabled:
            return
        findings.append(Finding(
            path=path, line=line_no, col=offset + rel + 1,
            rule=rule, severity=RULE_SEVERITY[rule],
            message=message, match=match_text,
        ))

    for match in SEMICOLON_RE.finditer(sentence):
        add("semicolon", "指令句中的分号串联要拆成两句；并列小标题的分号是公文合法格式，人工判断。",
            match.group(0), match.start())

    length = count_chars(sentence)
    if length > opts.max_chars:
        add("long-sentence", f"句子 {length} 字（上限 {opts.max_chars}）。拆开，或删掉不必要的信息。",
            f"{length} 字", 0)

    for match in NOMINALIZATION_RE.finditer(sentence):
        add("nominalization", f"虚动词 + 名词（「{match.group(0)}」）。直接用动词，写对象 + 结论。",
            match.group(0), match.start())

    for word in HYPE_WORDS:
        start = sentence.find(word)
        if start >= 0:
            add("hype-word", "黑话 / 营销词。换成具体事实或测量值；确属本域术语可 --disable hype-word。",
                word, start)

    for phrase in GONGWEN_CLICHES:
        start = sentence.find(phrase)
        if start >= 0:
            add("gongwen-cliche", "公文空话。换成具体动作 / 数据（谁、何时、从 A 到 B）。",
                phrase, start)

    for phrase in EMPTY_PHRASES:
        start = sentence.find(phrase)
        if start >= 0:
            add("empty-phrase", "套话接头词。删掉，下句直接说事。",
                phrase, start)

    for match in SUBLIMATION_RE.finditer(sentence):
        add("sublimation", "升华句式。删掉；段落在信息结束处结束。",
            match.group(0), match.start())

    for match in PARALLEL_RE.finditer(sentence):
        add("parallel-trigger", "三连排比触发词。拆成自然句，允许长短不齐；文眼处例外。",
            match.group(0), match.start())

    for match in DOUBLE_NEG_RE.finditer(sentence):
        add("double-negative", "双重否定。直接说是什么。",
            match.group(0), match.start())

    for match in COND_MISMATCH_RE.finditer(sentence):
        add("cond-mismatch", "充分必要混搭：「只有 A 才 B」（必要）、「只要 A 就 B」（充分），方向不可互换。",
            match.group(0), match.start())

    for match in EXCLAIM_RE.finditer(sentence):
        add("exclaim", "感叹号。语气平静，陈述句为主。",
            match.group(0), match.start())

    for match in PASSIVE_RE.finditer(sentence):
        add("passive-voice", "被字句。说清施事并改用主动，除非施事未知或无关。",
            match.group(0), match.start())

    for match in COMPOUND_ASPECT_RE.finditer(sentence):
        add("compound-aspect", "复合体貌。简单体貌够用就简化；表达当前相关性时保留。",
            match.group(0), match.start())

    for match in VAGUE_RE.finditer(sentence):
        add("vague-word", "含糊限定。给出数量、范围或条件；「必要时」若是真条件则保留。",
            match.group(0), match.start())

    for match in HALFWIDTH_RE.finditer(sentence):
        add("halfwidth-punct", "中文句中的半角标点。换成全角。",
            match.group(0), match.start())

    return findings


def analyze(text: str, path: str = "<stdin>", opts: Optional[Options] = None) -> List[Finding]:
    o = opts or Options()
    findings: List[Finding] = []
    rotation_hits: Dict[int, Dict[str, List[int]]] = {}
    dash_count = 0
    first_dash: Optional[Tuple[int, int]] = None
    in_fence = False

    for line_no, raw in enumerate(text.splitlines(), 1):
        stripped = raw.strip()
        if stripped.startswith("```") or stripped.startswith("~~~"):
            in_fence = not in_fence
            continue
        if in_fence:
            continue

        line = mask_line(raw)

        if "dash-join" not in o.disabled:
            for match in DASH_RE.finditer(line):
                dash_count += 1
                if first_dash is None:
                    first_dash = (line_no, match.start() + 1)

        if ("bold-density" not in o.disabled
                and not stripped.startswith("#")
                and "|" not in raw
                and len(BOLD_RE.findall(line)) > 1):
            findings.append(Finding(
                path=path, line=line_no, col=1,
                rule="bold-density", severity=RULE_SEVERITY["bold-density"],
                message="加粗每段 ≤1 处（表头与定义行除外）。只留真正关键词。",
                match=f"{len(BOLD_RE.findall(line))} 处",
            ))

        for cell_offset, cell in split_cells(line):
            mark = LIST_MARK_RE.match(cell)
            skip = mark.end() if mark else len(cell) - len(cell.lstrip())
            body = cell[skip:]
            if not body.strip():
                continue
            base = cell_offset + skip
            for sent_offset, sentence in iter_sentences(body, base):
                findings.extend(sentence_findings(sentence, sent_offset, line_no, path, o))
                if "synonym-rotation" not in o.disabled:
                    for group_index, group in enumerate(SYNONYM_GROUPS):
                        for member in group:
                            positions = member_occurrences(sentence, member)
                            if positions:
                                entry = rotation_hits.setdefault(group_index, {}).setdefault(
                                    member, [line_no, sent_offset + positions[0] + 1, 0])
                                entry[2] += len(positions)

    for group_index, members in sorted(rotation_hits.items()):
        if len(members) < 2:
            continue
        group = SYNONYM_GROUPS[group_index]
        keeper = max(members.items(), key=lambda item: (item[1][2], -group.index(item[0])))[0]
        found = "、".join(f"{name}×{data[2]}" for name, data in members.items())
        for member, (line_no, col, _count) in sorted(members.items(), key=lambda item: item[1][:2]):
            if member == keeper:
                continue
            findings.append(Finding(
                path=path, line=line_no, col=col,
                rule="synonym-rotation", severity=RULE_SEVERITY["synonym-rotation"],
                message=f"同义轮换：{found} 混用。一词一义：定一个名字全篇用它，建议「{keeper}」。",
                match=member,
            ))

    if ("dash-join" not in o.disabled and dash_count >= 2):
        total_chars = count_chars(mask_line(text)) or 1
        per_kilo = dash_count / total_chars * 1000
        if per_kilo > 2:
            findings.append(Finding(
                path=path, line=first_dash[0], col=first_dash[1],
                rule="dash-join", severity=RULE_SEVERITY["dash-join"],
                message=f"破折号 {dash_count} 处（每千字 {per_kilo:.1f}，上限 2）。破折号连接通常说明这句该拆。",
                match=f"{dash_count} 处",
            ))

    findings.sort(key=lambda f: (f.line, f.col, RULE_ORDER.index(f.rule)))
    return findings


def summarize(findings: Sequence[Finding], text: str, baseline: int) -> str:
    hard = sum(1 for f in findings if f.severity == HARD)
    total_chars = count_chars(mask_line(text))
    rate = (len(findings) / total_chars * 100) if total_chars else 0.0
    return (
        f"共 {len(findings)} 处发现（硬违规 {hard}，baseline {baseline}），"
        f"{total_chars} 字，每 100 字 {rate:.1f} 处\n"
        "情态（可能 / 疑似 / 通常 / 尚未确认）永不标记：置信度是内容。\n"
        "机械首查到此；语义保真与情态对照须按保真契约人工逐项。"
    )


def run(paths: Sequence[str], opts: Options, as_json: bool, stream) -> int:
    outputs: List[str] = []
    all_findings: List[Finding] = []
    combined: List[str] = []

    if paths:
        sources = []
        for path in paths:
            try:
                with open(path, "r", encoding="utf-8") as handle:
                    sources.append((path, handle.read()))
            except OSError as error:
                stream.write(f"{path}: 读不到文件：{error}\n")
                return 2
    else:
        sources = [("<stdin>", sys.stdin.read())]

    for path, text in sources:
        combined.append(text)
        findings = analyze(text, path, opts)
        all_findings.extend(findings)
        for finding in findings:
            outputs.append(finding.render())
        if not as_json:
            hard = sum(1 for f in findings if f.severity == HARD)
            if hard > opts.baseline:
                outputs.append(f"→ {path}: {hard} 处硬违规（baseline {opts.baseline}）")
            else:
                outputs.append(f"→ {path}: 硬违规 {hard} 处，未超过 baseline {opts.baseline}")

    if as_json:
        stream.write(json.dumps([f.as_dict() for f in all_findings], ensure_ascii=False, indent=2))
        stream.write("\n")
    else:
        for line in outputs:
            stream.write(line + "\n")
        stream.write(summarize(all_findings, "\n".join(combined), opts.baseline) + "\n")

    hard_total = sum(1 for f in all_findings if f.severity == HARD)
    return 1 if hard_total > opts.baseline else 0


def run_quiet(text: str, opts: Options) -> int:
    original = sys.stdin
    sys.stdin = io.StringIO(text)
    try:
        return run([], opts, False, io.StringIO())
    finally:
        sys.stdin = original


def selftest() -> int:
    failures: List[str] = []
    clean = Options()

    def rules(text: str, opts: Options = clean, path: str = "<selftest>") -> List[str]:
        return [finding.rule for finding in analyze(text, path, opts)]

    def check(name: str, condition: bool, detail: str = "") -> None:
        if condition:
            print(f"  ok   {name}")
        else:
            failures.append(f"{name} {detail}")
            print(f"  FAIL {name} {detail}")

    print("公文体检 linter 自检：")
    check("干净文本没有发现", rules("打开配置文件。读取第三行。把结果写入日志。") == [])
    check("情态永不标记（可能/疑似/尚未确认）",
          rules("请求可能已失败。初步排查怀疑与连接池耗尽，尚未确认。") == [])
    check("代码块里的分号不算", rules("```\n先开票；再发货\n```") == [])
    check("行内代码被屏蔽", rules("用 `a；b` 分隔即可。") == [])
    check("分号被判（建议类）", "semicolon" in rules("先开票；再发货。"))
    check("虚动词被判", "nominalization" in rules("我们对日志进行了分析。"))
    check("营销词被判", rules("这是一款无缝又强大的工具。").count("hype-word") == 2)
    check("套话被判", "empty-phrase" in rules("需要注意的是，缓存会过期。"))
    check("公文空话被判", "gongwen-cliche" in rules("各部门要高度重视安全生产。"))
    check("升华句被判", "sublimation" in rules("这意味着性能下降。"))
    check("排比触发词被判", "parallel-trigger" in rules("这不仅快，而且更稳。"))
    check("双重否定被判", "double-negative" in rules("这件事不是不可能。"))
    check("充分必要混搭被判（只要…才）", "cond-mismatch" in rules("只要校验通过才能发布。"))
    check("充分必要混搭被判（只有…就）", "cond-mismatch" in rules("只有校验通过就能发布。"))
    check("充分必要正确配对不报", rules("只有校验通过才能发布。只要校验通过就能发布。") == [])
    check("感叹号被判", "exclaim" in rules("上线成功！"))
    check("超长句被判", "long-sentence" in rules("把" + "很长的说明" * 9 + "写完了。"))
    check("同义轮换被判", "synonym-rotation" in rules("用户登录。客户付款。"))
    check("单一用词不报轮换", "synonym-rotation" not in rules("用户登录。用户付款。"))
    check("后缀挡住假命中（客户端 ≠ 客户）",
          "synonym-rotation" not in rules("客户端版本过旧。客户端重试。用户登录。"))
    check("含糊词是建议类", "vague-word" in rules("在必要时做适当调整。"))
    check("建议类不影响退出判定",
          all(f.severity == ADVISORY for f in analyze("日志被清空了。", "<selftest>", clean)))
    check("列表标记被剥掉", rules("- 打开文件。\n- 读取第三行。") == [])
    check("表格单元格分别检查", "semicolon" in rules("| 甲 | 先开票；再发货 |"))
    check("表格行不查加粗密度", "bold-density" not in rules("| **a** | **b** |"))
    check("加粗密度被判（每行 >1 处）", "bold-density" in rules("先做 **A**，再做 **B**。"))
    check("单处加粗不报", "bold-density" not in rules("先做 **A**，再做 B。"))
    check("破折号密度被判",
          "dash-join" in rules("优化——提升了性能——顺便——修了问题。"))
    check("--max-chars 收紧后长句被判",
          "long-sentence" in rules("读取配置并写入日志。", Options(max_chars=5)))
    check("disable 关得掉规则",
          "semicolon" not in rules("先开票；再发货。", Options(disabled=frozenset({"semicolon"}))))
    check("baseline 容忍硬违规", run_quiet("先开票！再发货！\n", Options(baseline=2)) == 0)
    check("baseline 不足时退出码 1", run_quiet("先开票！\n", Options(baseline=0)) == 1)

    if failures:
        print(f"selftest FAILED（{len(failures)} 项）")
        return 1
    print("selftest OK")
    return 0


def parse_args(argv: Sequence[str]) -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        prog="gongwen-lint.py",
        description="公文体检 linter：只查机械可判的规则，永不挑情态。",
    )
    parser.add_argument("files", nargs="*", help="要检查的文件；不给则读 stdin")
    parser.add_argument("--json", action="store_true", help="输出 JSON")
    parser.add_argument("--max-chars", type=int, default=40, help="句长上限（默认 40；指令步骤建议 25）")
    parser.add_argument("--baseline", type=int, default=0, help="容忍的硬违规数（存量文档接入用）")
    parser.add_argument("--disable", default="", help="要关掉的规则名，逗号分隔")
    parser.add_argument("--selftest", action="store_true", help="跑内置自检")
    parser.add_argument("--list-rules", action="store_true", help="列出规则与严重度")
    return parser.parse_args(argv)


def main(argv: Sequence[str]) -> int:
    args = parse_args(argv)
    if args.selftest:
        return selftest()
    if args.list_rules:
        for rule in RULE_ORDER:
            print(f"{RULE_SEVERITY[rule]:9} {rule}")
        return 0

    disabled = frozenset(name.strip() for name in args.disable.split(",") if name.strip())
    unknown = sorted(name for name in disabled if name not in RULE_SEVERITY)
    if unknown:
        print(f"未知规则名：{', '.join(unknown)}（用 --list-rules 看全部）", file=sys.stderr)
        return 2

    opts = Options(max_chars=args.max_chars, baseline=args.baseline, disabled=disabled)
    return run(args.files, opts, args.json, sys.stdout)


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
