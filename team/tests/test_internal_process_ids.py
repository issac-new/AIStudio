"""团队包里的内部过程标识与个人标识：入库文件的内容与路径一律零命中。

背景：`team/` 是对外分发副本。看板卡号、缺口编号、私有仓名指向读者查不到的对象；家庭域整域
不随公开包分发；家庭称呼与微信用户标识是个人数据。第一段（2026-12-05）清掉现行 Markdown
文档里的三类标识，第二段清掉历史件、代码常量与配置数据，守门随之从「只许减」改成零容忍。
`child-profile.md` 这类「引用名」按 public-repo-release 的口径保留——只要求本体文件不在树中。
"""
from __future__ import annotations

import re
import subprocess
from functools import lru_cache
from pathlib import Path

TEAM = Path(__file__).resolve().parents[2] / "team"

PATTERNS = {
    # 看板卡号：t_ 加 8 位十六进制；不豁免下划线前缀，wakeup_t_xxxxxxxx.sh 这类文件名与常量一并命中
    "card": re.compile(r"(?<![A-Za-z0-9])t_[0-9a-f]{8}(?![0-9a-f])"),
    # 缺口登记编号
    "gap": re.compile(r"gap-2026\d{4}-\d{3}"),
    # 本机私有仓名
    "repo": re.compile(r"life-workbench"),
    # 家庭域：域名、六个学科档位、环境变量前缀
    "family-domain": re.compile(r"(?i)k12edu|k12-(?:arts|character|chinese|language|physical|stem)\b"),
    # 家庭称呼与家庭域专有名词。末尾一支是「单字＋爸/妈」的称呼式昵称（2026-12-24 第三段：初版导出期带入的
    # 账户持有人家庭称谓，此前两段的词表都盖不住）；泛称「爸妈」「爸爸妈妈」不算。守门文件自身不写它的字面量
    "family-role": re.compile(r"爸爸|妈妈|孩子记忆|孩子昵称|孩子档案|children-registry|mom-feedback|dad-weixin|(?![爸妈])[\u4e00-\u9fff][爸妈]"),
    # 微信用户标识：全值与省略形
    "wxid": re.compile(
        r"(?<![A-Za-z0-9<_.-])[A-Za-z0-9_-]{20,}@im\.wechat|[A-Za-z0-9_-]{4,}\.\.\.@im\.wechat"
    ),
}
# 文件路径：卡号、缺口编号、私有仓名、家庭域的任何一段都不许出现在入库路径里
PATH_PATTERN = re.compile(r"t_[0-9a-f]{8}|gap-2026\d{4}-\d{3}|life-workbench|(?i:k12edu)|k12-(?:arts|character|chinese|language|physical|stem)")


def _tracked() -> list[str]:
    """只扫入库文件——那才是分发面。本地未入库的运行态（例如被忽略的 retired_jobs.json）不算；
    没有 git 时退回全目录。"""
    try:
        out = subprocess.run(
            ["git", "-C", str(TEAM.parent), "ls-files", "-z", "--", "team"],
            capture_output=True, check=True,
        ).stdout
    except (OSError, subprocess.CalledProcessError):
        return [p.relative_to(TEAM.parent).as_posix() for p in TEAM.rglob("*") if p.is_file() and ".git" not in p.parts]
    return [rel for rel in out.decode("utf-8", "surrogateescape").split("\0") if rel]


def find_hits(text: str) -> list[str]:
    return [f"{key} ×{len(rx.findall(text))}" for key, rx in PATTERNS.items() if rx.search(text)]


@lru_cache(maxsize=1)
def _scan() -> tuple[list[str], list[str]]:
    offenders: list[str] = []
    bad_paths: list[str] = []
    me = Path(__file__).resolve()
    for rel in _tracked():
        if PATH_PATTERN.search(rel):
            bad_paths.append(rel)
        path = TEAM.parent / rel
        if not path.is_file() or ".git" in path.parts or path.resolve() == me:
            continue
        try:
            raw = path.read_bytes()
        except OSError:
            continue
        if b"\0" in raw:
            continue
        hits = find_hits(raw.decode("utf-8", "replace"))
        if hits:
            offenders.append(f"{rel}：{', '.join(hits)}")
    return offenders, bad_paths


def test_internal_identifiers_absent_from_content_and_paths():
    offenders, bad_paths = _scan()
    assert not offenders and not bad_paths, (
        "公开包出现内部过程/个人标识——\n" + "\n".join(offenders[:10] + bad_paths[:10])
    )


def test_detector_catches_every_class_on_content_and_paths():
    samples = [
        ("card", "派发到 t_1adfee32 之后收卡"),
        ("card", "scripts/wakeup_t_a6b4127b.sh"),
        ("gap", "来源 gap-20260925-025"),
        ("repo", "workspace/life-workbench/scripts"),
        ("family-domain", "<private-domain>-orchestrator、k12-stem、K12EDU_WEIXIN_TOKEN"),
        ("family-role", "爸爸 妈妈 孩子记忆 dad-weixin"),
        ("family-role", "供甲爸知悉、待乙妈终裁"),
        ("wxid", "wxid_xxxxxxxxxxxxxxxx@im.wechat"),
    ]
    for key, text in samples:
        assert any(hit.startswith(key + " ") for hit in find_hits(text)), f"检测器漏掉 {key}：{text}"
    # 称呼式昵称换任何一个前置字都要命中（守门自身的等价变异对照）
    for bad in ("供丙爸知悉", "待丁妈终裁", "戊爸 / orchestrator"):
        assert any(hit.startswith("family-role ") for hit in find_hits(bad)), f"检测器漏掉称呼式昵称：{bad}"
    for label, path in {
        "card in path": "team/x/scripts/wakeup_t_1adfee32.sh",
        "family domain in path": "team/x/k12-stem/config.yaml",
        "private repo in path": "team/x/life-workbench/run.sh",
    }.items():
        assert PATH_PATTERN.search(path), f"路径检测漏掉 {label}"
    # 占位符与通用说法不得误报
    for clean in ("<card-id>", "<gap-id>", "<nightly-loop-repo>", "YOURWORKBENCH", "<private-domain>", "t_evals179043484",
                  "t_[0-9a-f]{8}", "K12 雷达", "macbook12", "家长", "孩子", "母亲的论证", "second account holder's WeChat",
                  "账户持有人裁决、账户持有人终裁", "爸妈"):
        assert not find_hits(clean), f"误报：{clean}"
        assert not PATH_PATTERN.search(clean), f"路径误报：{clean}"
