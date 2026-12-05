"""团队包里的内部过程标识与个人标识：现行文档零命中，其余类别只许减。

背景：`team/` 是对外分发副本。看板卡号、缺口编号、私有仓名指向读者查不到的对象；
微信用户标识是个人数据。第一段（2026-12-05）清掉了现行 Markdown 文档里的三类标识，
历史件、代码常量与配置数据里的残留登记在 ALLOWED_TOTALS，每轮清理后把数字下调到实测值。
"""
from __future__ import annotations

import re
import subprocess
from collections import Counter
from functools import lru_cache
from pathlib import Path

TEAM = Path(__file__).resolve().parents[2] / "team"

PATTERNS = {
    # 看板卡号：t_ 加 8 位十六进制；前面是下划线的不算（wakeup_t_xxxxxxxx.sh 这类文件名另议）
    "card": re.compile(r"(?<![A-Za-z0-9_])t_[0-9a-f]{8}(?![0-9a-f])"),
    # 缺口登记编号
    "gap": re.compile(r"gap-2026\d{4}-\d{3}"),
    # 本机私有仓名
    "repo": re.compile(r"life-workbench"),
    # 微信用户标识：全值与省略形，任何类别都不许出现
    "wxid": re.compile(
        r"(?<![A-Za-z0-9<_.-])[A-Za-z0-9_-]{20,}@im\.wechat|[A-Za-z0-9_-]{4,}\.\.\.@im\.wechat"
    ),
}
DOC_SUFFIXES = {".md", ".markdown", ".txt"}
CODE_SUFFIXES = {".py", ".sh", ".js", ".ts", ".mjs", ".ps1", ".bat", ".jsonl"}

# (模式, 类别) → 允许的残留处数。数字只能下调；低于登记值时测试会要求把这里改成实测值。
ALLOWED_TOTALS = {
    ("card", "历史件"): 339,
    ("card", "代码"): 64,
    ("card", "配置与数据"): 44,
    ("gap", "历史件"): 366,
    ("gap", "配置与数据"): 68,
    ("gap", "代码"): 30,
    ("repo", "历史件"): 98,
    ("repo", "代码"): 57,
    ("repo", "配置与数据"): 5,
}


def _category(rel: str) -> str:
    if ".stale-pre-" in rel or "/_archive/design-doc-legacy/" in rel:
        return "历史件"
    name = rel.rsplit("/", 1)[-1]
    suffix = "." + name.rsplit(".", 1)[-1] if "." in name else ""
    if suffix in DOC_SUFFIXES:
        return "文档"
    if suffix in CODE_SUFFIXES:
        return "代码"
    return "配置与数据"


def _tracked() -> list[Path]:
    """只扫入库文件——那才是分发面。本地未入库的运行态（例如被忽略的 retired_jobs.json）不算；
    没有 git 时退回全目录。"""
    try:
        out = subprocess.run(
            ["git", "-C", str(TEAM.parent), "ls-files", "-z", "--", "team"],
            capture_output=True, check=True,
        ).stdout
    except (OSError, subprocess.CalledProcessError):
        return [p for p in TEAM.rglob("*") if p.is_file() and ".git" not in p.parts]
    return [TEAM.parent / rel for rel in out.decode("utf-8", "surrogateescape").split("\0") if rel]


@lru_cache(maxsize=1)
def _scan() -> tuple[Counter, dict[str, list[str]]]:
    # 两个用例共用一次扫描；本文件自带模式示例，不计入
    totals: Counter = Counter()
    offenders: dict[str, list[str]] = {}
    me = Path(__file__).resolve()
    for path in _tracked():
        if not path.is_file() or ".git" in path.parts or path.resolve() == me:
            continue
        try:
            raw = path.read_bytes()
        except OSError:
            continue
        if b"\0" in raw:
            continue
        text = raw.decode("utf-8", "replace")
        rel = path.relative_to(TEAM).as_posix()
        for key, rx in PATTERNS.items():
            hits = len(rx.findall(text))
            if hits:
                totals[(key, _category(rel))] += hits
                offenders.setdefault(key, []).append(f"{rel} ×{hits}")
    return totals, offenders


def test_current_docs_and_wechat_ids_are_clean():
    totals, offenders = _scan()
    leaked = [(key, cat, n) for (key, cat), n in sorted(totals.items()) if cat == "文档" or key == "wxid"]
    if leaked:
        detail = "; ".join(f"{key}/{cat} 共 {n} 处，例如 {offenders[key][:5]}" for key, cat, n in leaked)
        raise AssertionError(f"现行文档或任意位置出现内部过程/个人标识——{detail}")


def test_residuals_are_registered_and_only_shrink():
    totals, offenders = _scan()
    problems = []
    for (key, cat), allowed in ALLOWED_TOTALS.items():
        actual = totals.get((key, cat), 0)
        if actual > allowed:
            problems.append(f"{key}/{cat} 残留 {actual} 处，超过登记的 {allowed} 处；命中：{offenders[key][:6]}")
        elif actual < allowed:
            problems.append(f"{key}/{cat} 残留降到 {actual} 处，请把 ALLOWED_TOTALS 从 {allowed} 下调到 {actual}")
    unknown = [(key, cat, n) for (key, cat), n in totals.items() if (key, cat) not in ALLOWED_TOTALS]
    assert not problems and not unknown, "\n".join(problems + [f"未登记的类别：{unknown}"])
