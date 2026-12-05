"""公开包不分发的技能：分发副本里不得出现其本体，发布技能的文档必须点名它并带本体确认命令。"""
from __future__ import annotations

from pathlib import Path

REPO = Path(__file__).resolve().parents[2]
TEAM = REPO / "team"
RELEASE_SKILL = TEAM / "skills" / "devops" / "public-repo-release" / "SKILL.md"
RELEASE_PATTERNS = RELEASE_SKILL.parent / "references" / "secret-scan-patterns.md"

# 单一事实源：新增不分发的技能只改这里，三份对账由下面的用例负责。
NEVER_PUBLISH_SKILLS = ("closed-webapp-bundle-recon",)


def test_never_publish_skills_are_absent_from_team_tree():
    # 回流入分发副本（同步、解引用复制）时在这里拦下，不等到对外发布
    present = sorted(
        str(path.relative_to(REPO)) for name in NEVER_PUBLISH_SKILLS for path in TEAM.rglob(name)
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
