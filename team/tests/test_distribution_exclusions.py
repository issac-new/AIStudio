"""公开包不分发的对象：技能与团队。分发副本里不得出现其本体与登记条目，发布技能的文档必须点名并带核对规则。"""
from __future__ import annotations

import importlib
import importlib.util
import re
import subprocess
from pathlib import Path

import pytest

REPO = Path(__file__).resolve().parents[2]


def _sibling_ids():
    """跳过面与全仓读取助手取自同目录的 test_internal_process_ids（单一事实源）。
    被别的脚本按路径单独装载本文件时（仓外的重出工具就是这样），同目录不在模块搜索路径上，按文件路径再装载一次。"""
    try:
        return importlib.import_module("test_internal_process_ids")
    except ModuleNotFoundError:
        spec = importlib.util.spec_from_file_location(
            "test_internal_process_ids", str(Path(__file__).with_name("test_internal_process_ids.py")))
        mod = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(mod)
        return mod


_IDS = _sibling_ids()
OUTSIDE_TEAM_SKIP = _IDS.OUTSIDE_TEAM_SKIP
_repo_text_files = _IDS._repo_text_files
_tracked_repo = _IDS._tracked_repo

TEAM = REPO / "team"
RELEASE_SKILL = TEAM / "skills" / "devops" / "public-repo-release" / "SKILL.md"
RELEASE_PATTERNS = RELEASE_SKILL.parent / "references" / "secret-scan-patterns.md"

# 单一事实源：新增不分发的技能只改这里，三份对账由下面的用例负责。
NEVER_PUBLISH_SKILLS = ("closed-webapp-bundle-recon",)


def test_never_publish_skills_are_absent_from_team_tree():
    # 回流入分发副本（同步、解引用复制）时在这里拦下，不等到对外发布
    present = sorted(
        f"team/{rel}" for name in NEVER_PUBLISH_SKILLS for rel in _tracked_team_files() if Path(rel).name == name
    )
    assert present == [], f"不分发的技能出现在分发副本里：{present}"


def _section(text: str, heading: str) -> str:
    """二级小节正文：从 `## <heading>`（标题可带括注）到下一个二级标题之间。"""
    marker = f"\n## {heading}"
    start = text.index("\n", text.index(marker)) + 1
    end = text.find("\n## ", start)
    return text[start:] if end == -1 else text[start:end]


def test_release_skill_names_every_never_publish_skill():
    # 只认规则所在的小节：名字出现在别处（扫描命令、示例）不算点名
    required = {
        RELEASE_SKILL: "常驻规则",
        RELEASE_PATTERNS: "不分发的技能",
    }
    missing = {}
    for doc, heading in required.items():
        body = _section(doc.read_text(encoding="utf-8"), heading)
        absent = [name for name in NEVER_PUBLISH_SKILLS if name not in body]
        if absent:
            missing[f"{doc.name}##{heading}"] = absent
    assert missing == {}, f"发布技能的规则小节没有点名不分发的技能：{missing}"


def test_release_patterns_file_has_the_body_check_for_every_never_publish_skill():
    text = RELEASE_PATTERNS.read_text(encoding="utf-8")
    missing = [name for name in NEVER_PUBLISH_SKILLS if f'-name "{name}"' not in text]
    assert missing == [], f"扫描清单缺少本体确认命令：{missing}"


# ---- 不分发的团队（2026-12-25 用户令：eda teams 的内容不要带；家庭域团队由 test_internal_process_ids 的 family-domain 项负责）----
NEVER_PUBLISH_TEAM = "eda"
# 路径里按 `-`、`_`、`.` 切词后含团队名的文件与目录一律不许出现；名字里切不出团队名的团队文件在这里点名
NEVER_PUBLISH_TEAM_FILES = (
    "profiles/_shared/knowledge/readsemi_advanced_packaging_domain.md",
)
# 整词团队名只许出现在这些文件里（行业选题、情报数据、调研台账、发布规则、自述说明），行数守恒；加一处都要过评审再改这里
TEAM_MENTION_ALLOWLIST = {
    "README.md": 4,
    "README_zh.md": 3,
    "profiles/orchestrator/scripts/fetch_wechat_keywords.py": 1,
    "skills/devops/nightly-intel-radar/SKILL.md": 2,
    "skills/devops/nightly-report-delivery/SKILL.md": 1,
    "skills/devops/public-repo-release-orch/SKILL.md": 2,
    "skills/devops/public-repo-release/references/secret-scan-patterns.md": 1,
    "skills/hack-team/reverse-ecosystem-index/data/entries.json": 14,
    "shared/research/tech-components-ledger-20261027/tech-components-ledger.md": 9,
    "shared/research/tech-components-ledger-20261027/archive/tech-components-ledger-20261027.md": 1,
}
TEAM_WORD = re.compile(r"(?i)(?<![A-Za-z0-9])" + re.escape(NEVER_PUBLISH_TEAM) + r"(?![A-Za-z0-9])")
TEAM_REGISTRIES = (
    "shared/profiles.yaml",
    "shared/domain-registry.yaml",
    "shared/capability-graph.yaml",
    "shared/.model-snapshot.json",
)
# 发布规则的杂质清单同类：同步工具留下的陈旧备份副本
STALE_COPY = re.compile(r"\.stale-pre-|(^|[/])\.bak(?![a-z])|\.rollback")
SKIP_DIRS = {"tests", "__pycache__", ".git"}


def _tracked_team_files():
    """分发面＝git 跟踪面（扫描面等于分发面）。本地检出的运行态文件（team/.gitignore
    忽略的影子账本等）不随包分发，按文件系统扫会把它们当分发内容——2026-12-25 推送实录：
    主检出的 action_gate_shadow.jsonl 里整词 eda ×233 把白名单守门假红。"""
    out = subprocess.run(
        ["git", "ls-files", "--", "."], cwd=TEAM, capture_output=True, text=True, check=True,
    ).stdout.splitlines()
    return sorted(set(out))


def _team_text_files():
    for rel in _tracked_team_files():
        if SKIP_DIRS & set(Path(rel).parts):
            continue
        try:
            yield rel, (TEAM / rel).read_text(encoding="utf-8")
        except (UnicodeDecodeError, OSError):
            # 二进制或读不出的是另一类问题（隐私守门与脚本语法守门各自负责）
            continue


def _diff(found: dict, expected: dict) -> str:
    extra = {k: v for k, v in found.items() if k not in expected}
    missing = {k: v for k, v in expected.items() if k not in found}
    changed = {k: (found[k], expected[k]) for k in found if k in expected and found[k] != expected[k]}
    return f"白名单外出现 {extra}；白名单里没有 {missing}；行数变了（实数, 钉的）{changed}"


def test_never_publish_team_files_are_absent_from_team_tree():
    # 回流入分发副本（同步、解引用复制）时在这里拦下，不等到对外发布
    def named_after_team(name: str) -> bool:
        return NEVER_PUBLISH_TEAM in [token.lower() for token in re.split(r"[-_.]", name)]

    present = []
    for rel in _tracked_team_files():
        parts = Path(rel).parts
        if any(named_after_team(part) for part in parts):
            present.append(rel)
        elif rel in NEVER_PUBLISH_TEAM_FILES:
            present.append(rel)
    assert present == [], f"不分发的团队文件出现在分发副本里：{sorted(present)}"


def test_never_publish_team_absent_from_registries():
    hits = {rel: len(TEAM_WORD.findall((TEAM / rel).read_text(encoding="utf-8"))) for rel in TEAM_REGISTRIES}
    hits = {k: v for k, v in hits.items() if v}
    assert hits == {}, f"不分发的团队仍有登记条目：{hits}"


def test_team_word_only_in_allowlisted_files_with_pinned_counts():
    found = {rel: len(TEAM_WORD.findall(text)) for rel, text in _team_text_files() if TEAM_WORD.search(text)}
    assert found == TEAM_MENTION_ALLOWLIST, _diff(found, TEAM_MENTION_ALLOWLIST)


def test_team_tree_has_no_stale_backup_copies():
    stale = [rel for rel in _tracked_team_files() if STALE_COPY.search(Path(rel).name)]
    assert stale == [], f"同步工具留下的陈旧备份副本出现在分发副本里：{stale}"


def test_team_word_outside_team_only_in_governance_records():
    # 2026-12-26 主干隐私面清偿批：运行时记录与测试夹具都在团队目录之外，重出规则此前盖不到。
    # 团队目录之外，整词团队名只许出现在项目自己的治理记录里（规格、收据账本、发布说明与清单如实记着
    # 这件事，沿用旧版发布件重出规格的裁决）；跳过面与 test_internal_process_ids 共用一处定义
    if not _tracked_repo():
        pytest.skip("没有 git，取不到入库面")
    found = {
        rel: len(TEAM_WORD.findall(text))
        for rel, text in _repo_text_files(("team/", *OUTSIDE_TEAM_SKIP))
        if TEAM_WORD.search(text)
    }
    assert found == {}, f"团队目录之外的非治理面出现不分发的团队名：{found}"
