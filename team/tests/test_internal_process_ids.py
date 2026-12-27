"""团队包里的内部过程标识与个人标识：入库文件的内容与路径一律零命中。

背景：`team/` 是对外分发副本。看板卡号、缺口编号、私有仓名指向读者查不到的对象；家庭域整域
不随公开包分发；家庭称呼与微信用户标识是个人数据。第一段（2026-12-05）清掉现行 Markdown
文档里的三类标识，第二段清掉历史件、代码常量与配置数据，守门随之从「只许减」改成零容忍。
`child-profile.md` 这类「引用名」按 public-repo-release 的口径保留——只要求本体文件不在树中。

团队目录之外的扩面（2026-12-26 主干隐私面清偿批，规格 `2026-12-26-main-privacy-surface-closeout.md`）：
补丁注释、运行时镜像与周评都在团队目录之外，重出规则此前盖不到。已知私密取值按摘要前缀钉值——
称呼式昵称盖全树（上游基线之外），本机用户名与外置盘卷名盖团队目录；家庭域标识在团队目录之外
的可执行与分发面零容忍，只留钉数的残余。项目自己的治理记录如实记着这些事，不扫；上游基线不扫。
"""
from __future__ import annotations

import hashlib
import re
import subprocess

import pytest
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


# ---- 团队目录之外的扩面（2026-12-26）----
# 已知私密取值只按 sha256 前缀认，本文件不写字面量。钉的是历史上真的漏进过公开发布面的三个值；
# 换一个新取值这里不认，团队目录内的形状规则（上面 family-role 一项）仍是第一道
PINNED_DIGESTS = {
    "称呼式昵称": "03eb48f8",
    "本机用户名": "df9e5b8b",
    "外置盘卷名": "47eec1b6",
}
# 本机路径形状：/Users/<名>、/Volumes/<名>、Windows 的 Users\<名>
LOCAL_PATH_SEGMENT = re.compile(r"(?:/Users/|/Volumes/|(?<![A-Za-z])Users\\{1,2})([^/\\\"'`\s)<>,;：]+)")
# 团队目录之外不扫的面：上游基线，与项目自己的治理记录（规格、收据账本、发布说明与清单里如实记着这些事）
OUTSIDE_TEAM_SKIP = ("vendor/", "docs/", ".swarm-yuan/", ".qgate/", "evidence/", "RELEASE-NOTES.md", "RELEASE-MANIFEST.json")
# 家庭域标识在团队目录之外的残余，按文件钉数。2026-12-27 起为零：补丁 828 新增测试里的档位样本名
# （adapter_profile 的一个样本值，产品代码不引用）换成了中性的 sample-orchestrator。再出现就是新带进来的；
# 确属功能常量、换掉会改变行为的，才在这里按文件钉数并写明原因
FAMILY_DOMAIN_RESIDUAL: dict[str, int] = {}


def _tracked_repo() -> list[str]:
    """全仓入库文件。没有 git 就没有「入库面」可扫，调用方跳过，不空扫成假绿。"""
    try:
        out = subprocess.run(
            ["git", "-C", str(TEAM.parent), "ls-files", "-z"], capture_output=True, check=True,
        ).stdout
    except (OSError, subprocess.CalledProcessError):
        return []
    return [rel for rel in out.decode("utf-8", "surrogateescape").split("\0") if rel]


def _repo_text_files(skip: tuple[str, ...]):
    """逐个产出不在跳过面里的入库文件文本；二进制、读不出的与本文件跳过。"""
    me = Path(__file__).resolve()
    for rel in _tracked_repo():
        if rel.startswith(skip):
            continue
        path = TEAM.parent / rel
        try:
            if not path.is_file() or ".git" in path.parts or path == me:
                continue
            raw = path.read_bytes()
        except OSError:
            continue
        if b"\0" not in raw:
            yield rel, raw.decode("utf-8", "replace")


def _line_of(text: str, pos: int) -> int:
    return text.count("\n", 0, pos) + 1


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


def test_known_private_values_absent_by_digest():
    # 称呼盖全树（上游基线之外）；本机用户名与卷名盖团队目录——仓里别处的本机路径属治理记录与功能默认值，另案
    if not _tracked_repo():
        pytest.skip("没有 git，取不到入库面")
    nick, user, volume = (PINNED_DIGESTS[key] for key in ("称呼式昵称", "本机用户名", "外置盘卷名"))
    offenders = []
    for rel, text in _repo_text_files(("vendor/",)):
        for match in PATTERNS["family-role"].finditer(text):
            if hashlib.sha256(match.group(0).encode("utf-8")).hexdigest().startswith(nick):
                offenders.append(f"{rel}:{_line_of(text, match.start())} 称呼式昵称")
        if not rel.startswith("team/"):
            continue
        for match in LOCAL_PATH_SEGMENT.finditer(text):
            digest = hashlib.sha256(match.group(1).encode("utf-8")).hexdigest()
            if digest.startswith(user) or digest.startswith(volume):
                offenders.append(f"{rel}:{_line_of(text, match.start())} 本机用户名或卷名")
    assert offenders == [], "公开面出现已知私密取值——\n" + "\n".join(offenders[:10])


def test_family_domain_ids_outside_team_only_pinned_residual():
    if not _tracked_repo():
        pytest.skip("没有 git，取不到入库面")
    found = {
        rel: hits
        for rel, text in _repo_text_files(("team/", *OUTSIDE_TEAM_SKIP))
        if (hits := len(PATTERNS["family-domain"].findall(text)))
    }
    assert found == FAMILY_DOMAIN_RESIDUAL, (
        f"团队目录之外的家庭域标识 {found}，应为钉数残余 {FAMILY_DOMAIN_RESIDUAL}；残余消失或变多都先查清再来改钉数"
    )
