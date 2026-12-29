#!/usr/bin/env python3
"""Skill-board drift watchdog. Silent when healthy; prints report only on drift.
Baseline: devops/skill-board-scoping (2026-08-05).
Exit 0 always when healthy so cron stays quiet; non-zero on drift so the
scheduler surfaces an alert."""
import os, sys
from pathlib import Path

HERMES = Path.home() / ".hermes"
SHARED = HERMES / "skills"
PROFILES = HERMES / "profiles"

# 2026-08-18: EXPECTED 改为从 shared/profiles.yaml 动态推导(单一事实源)。
# 旧硬编码基线(orchestrator=385 等)本身固化了技能膨胀; 现在期望值 = board
# (skills_enabled ∪ skills_pinned) 在共享层下的实际 SKILL.md 数, fence 执行后
# 应恰好命中。
import re as _re

def _load_boards():
    # 2026-09-04: parse with yaml.safe_load instead of the hand-rolled line
    # scanner. profiles.yaml is machine-rewritten by PyYAML (skill-board
    # tooling), which emits anchors/aliases ("skills_enabled: *id006") that
    # carry NO list items on the alias line — the line scanner silently
    # collected empty sets for every aliased profile (data-flink,
    # [已移除], ...) and flagged them UNSCOPED/DRIFT. safe_load resolves
    # anchors/aliases to the real lists.
    boards = {}
    try:
        import yaml
        with open(HERMES / "shared" / "profiles.yaml", encoding="utf-8") as f:
            doc = yaml.safe_load(f) or {}
    except FileNotFoundError:
        return boards
    except Exception:
        return boards
    if not isinstance(doc, dict):
        return boards
    doc = doc.get("profiles", doc)  # 2026-09-04: file nests profiles under top-level "profiles:"
    for prof, spec in doc.items():
        if not isinstance(spec, dict) or prof.startswith("shared_config"):
            continue
        items = set()
        pinned = set()
        for k in ("skills_enabled", "skills_pinned"):
            v = spec.get(k)
            if isinstance(v, list):
                items.update(str(x) for x in v)
                if k == "skills_pinned":
                    pinned.update(str(x) for x in v)
        if items:
            boards[prof] = items
            PINNED[prof] = pinned
    return boards


PINNED = {}

def _expected_count(board, prof_dir=None):
    """共享层推导的期望技能数; 2026-12-13 追加: 已钉(pinned)而共享层没有的
    自定义技能按 profile 侧真实目录计数——pin 是显式声明, 计入期望;
    未 pin 的私挂目录不计, 不掩盖膨胀。"""
    n = 0
    for cat in board:
        d = SHARED / cat
        if not d.is_dir():
            if prof_dir is not None:
                pd = prof_dir / cat
                if pd.is_dir() and not pd.is_symlink():
                    if (pd / "SKILL.md").exists():
                        n += 1
                    else:
                        n += sum(1 for sub in pd.iterdir()
                                 if sub.is_dir() and (sub / "SKILL.md").exists())
            continue
        if (d / "SKILL.md").exists():   # 顶层单例技能
            n += 1
            continue
        n += sum(1 for sub in d.iterdir() if sub.is_dir() and (sub / "SKILL.md").exists())
    return n

EXPECTED = {p: _expected_count(b, PROFILES / p / "skills")
            for p, b in _load_boards().items()
            if _expected_count(b, PROFILES / p / "skills") > 0}
TOLERANCE = 0.25          # ±25% drift allowed before flagging
HARD_MIN, HARD_MAX = 20, 700   # absolute sanity rails (全家桶 regression => ~1000); 2026-12-16: 600→700 (hack-forensics 合法增长至 614 触顶, 700 仍低于 regression 防线 1000)

def count_skills(skills_dir: Path) -> int:
    n = 0
    for root, _dirs, files in os.walk(skills_dir, followlinks=True):
        # maxdepth 3 equivalent
        depth = len(Path(root).relative_to(skills_dir).parts)
        if depth >= 3:
            _dirs[:] = []
            continue
        n += files.count("SKILL.md")
    return n

def count_real_dir_categories(skills_dir: Path) -> int:
    """Count top-level categories that are REAL directories (not symlinks).

    Update's bundled-skill seeding copytree materialises shared categories as
    real dirs inside profiles; symlinked categories are the canonical shape.
    A healthy profile should have ~0 real-dir copies of shared categories.
    """
    if not skills_dir.exists():
        return 0
    return sum(
        1
        for entry in skills_dir.iterdir()
        if entry.is_dir() and not entry.is_symlink() and not entry.name.startswith(".")
    )

def broken_links() -> list:
    bad = []
    bases = [SHARED] + [p / "skills" for p in PROFILES.iterdir()
                        if p.is_dir() and not p.name.startswith(("_", "."))
                        and (p / "skills").exists()]
    for base in bases:
        for entry in base.iterdir():
            if entry.is_symlink() and not entry.exists():
                bad.append(str(entry))
    return bad

problems = []

# ---- 2026-12-27 profile-layer pure-stub self-heal state (<card-id>) --------
# Board source identical to EXPECTED's; loaded once. Heal caps: mass seeding
# waves go through the same reversible archive path, but a runaway seeder
# must not move unbounded dirs in one night — leftovers stay flagged for a human.
import shutil as _p_shutil
import time as _p_time

_BOARDS = _load_boards()
_PROF_HEAL_CAP = 400          # total per run
_PROF_HEAL_PER_PROFILE = 25   # blast-radius guard per profile
_prof_heal_total = 0
_prof_heal_per_profile: dict = {}


def _prof_stub_heal(prof: str, catdir) -> bool:
    """Archive a profile-layer pure-DESCRIPTION stub (no SKILL.md anywhere).

    Off-board category  -> move to ~/.hermes/skills-archive/<prof>/_stub-
    quarantine-<date>/ (MANIFEST with recall command; nothing but a seeded
    DESCRIPTION.md is moved). Boarded category  -> same archive, then replace
    with a category-level symlink to the shared farm (canonical healthy
    shape; count_skills follows symlinks so the expected-count check stays
    green). Returns True when healed (caller skips DIRCOPIES flagging).
    """
    global _prof_heal_total
    if _prof_heal_total >= _PROF_HEAL_CAP:
        return False
    if _prof_heal_per_profile.get(prof, 0) >= _PROF_HEAL_PER_PROFILE:
        return False
    board = _BOARDS.get(prof)
    if board is None:
        return False  # unscoped profile: rule 2 already flags UNSCOPED
    cat = catdir.name
    boarded = cat in board
    stamp = _p_time.strftime("%Y%m%d")
    qroot = HERMES / "skills-archive" / prof / ("_stub-quarantine-" + stamp)
    try:
        qroot.mkdir(parents=True, exist_ok=True)
        dest = qroot / cat
        _n = 2
        while dest.exists():
            dest = qroot / f"{cat}-{_n}"
            _n += 1
        _p_shutil.move(str(catdir), str(dest))
        action = "archived off-board stub"
        if boarded and (SHARED / cat).is_dir():
            catdir.symlink_to(SHARED / cat)
            action = "replaced boarded stub with category symlink"
        (qroot / f"MANIFEST-{dest.name}.md").write_text(
            f"# {prof}/{cat} profile 空壳自愈归档（{_p_time.strftime('%Y-%m-%d %H:%M:%S')}）\n\n"
            f"- 原路径: {catdir}\n"
            f"- 判定: profile 层纯 DESCRIPTION 空壳（树内无 SKILL.md）\n"
            f"- 处置: {action}\n"
            f"- 成因: 同步波（update/gateway/PM fail-open 播种）物化真目录\n"
            f"- 召回: rm {catdir} 2>/dev/null; mv {dest} {catdir}\n",
            encoding="utf-8",
        )
    except OSError:
        return False  # heal failed: fall through to normal flagging
    _prof_heal_total += 1
    _prof_heal_per_profile[prof] = _prof_heal_per_profile.get(prof, 0) + 1
    print(f"self-heal: {prof}/{cat} {action} -> {dest}")
    return True

# ---------------------------------------------------------------------------

# 1. per-profile drift
for prof, expected in EXPECTED.items():
    if not (PROFILES / prof).exists():
        continue  # 已声明但尚未创建的 profile(architect/hack-c2 等)不算漂移
    sd = PROFILES / prof / "skills"
    if not sd.exists():
        problems.append(f"MISSING skills dir: {prof}")
        continue
    # 1a. 先自愈 profile 层纯空壳再计数——boarded 空壳置换 symlink 后
    # count_skills(followlinks) 才能在本轮计入共享技能，避免「修好的当夜
    # 仍报 DRIFT」的顺序病（self-heal 失败自动落回下方正常判据）。
    for e in list(sd.iterdir()):
        if (e.is_dir() and not e.is_symlink()
                and not e.name.startswith(".")
                and not any(e.rglob("SKILL.md"))):
            _prof_stub_heal(prof, e)
    actual = count_skills(sd)
    lo, hi = max(HARD_MIN, int(expected * (1 - TOLERANCE))), min(HARD_MAX, int(expected * (1 + TOLERANCE)))
    if not (lo <= actual <= hi):
        problems.append(f"DRIFT {prof}: indexed={actual} expected~{expected} (allowed {lo}-{hi})")
    # Shape check: real-dir copies of shared categories should be ~0.
    # >0 means update's bundled seeding (sync_skills copytree) materialised
    # shared skills as real dirs instead of symlinks — the 2026-08-06 bug.
    # orchestrator is exempt: it owns the custom real-dir skills (hub/curator).
    # Only flag real dirs whose category ALSO exists in the shared layer —
    # custom-only real dirs (e.g. [已移除]) are legitimate.
    if prof == "orchestrator":
        continue
    real_dir_copies = []
    for e in sd.iterdir():
        if not (e.is_dir() and not e.is_symlink()
                and not e.name.startswith(".") and (SHARED / e.name).is_dir()):
            continue
        # 2026-12-13 v3.22 三分补全: 纯共享副本才计 DIRCOPIES; 含自定义条目
        # (shared 无同名)的混合/自留地目录不报——裸名匹配会冤枉合法自定义目录
        # (实测: <private-domain>-orchestrator/<private-domain> 装的是自定义 child-observation-analysis)。
        shared_names = {x.name for x in (SHARED / e.name).iterdir()}
        prof_names = {x.name for x in e.iterdir()}
        if prof_names <= shared_names:
            real_dir_copies.append(e.name)
    if real_dir_copies:
        problems.append(
            f"DIRCOPIES {prof}: {len(real_dir_copies)} real-dir shared-category copies "
            f"({', '.join(real_dir_copies)}) "
            f"(should be symlinks; run post-merge apply_board demote)"
        )

# 2. unknown active profiles not in baseline (new profile created without board scoping)
for p in PROFILES.iterdir():
    if not p.is_dir() or p.name.startswith(("_", ".")) or p.name.endswith(".archived"):
        continue
    if (p / "skills").exists() and p.name not in EXPECTED:
        problems.append(f"UNSCOPED profile (not in baseline mapping): {p.name} -> apply skill-board-scoping")

# 3. broken symlinks
for b in broken_links():
    problems.append(f"BROKEN link: {b}")

# 4. zero-skill stub categories in shared (skip dot-dirs like .curator_backups/.hub)
# 2026-12-24 self-heal (<card-id>): ungoverned default-home syncs (hermes update /
# gateway restart / PM plugin-check run with HERMES_HOME=~/.hermes =>
# _current_profile_name()=None => allowlist=None fail-open) re-seed bundled
# DESCRIPTION-only stubs for off-board categories on every run. note-taking is the
# proven case: bundled obsidian is deferred to external studio-skills, so the
# category can never fill; board removal (2026-12-20) only fences profiles under
# profiles/. Heal = archive DESCRIPTION-only OFF-BOARD stubs (reversible, same
# _stub-quarantine convention as 2026-12-13/16/20); BOARDed stubs keep flagging
# (real config drift, exactly what this rule caught on 12-04/12-18). Fail-closed:
# when the board cannot be parsed, heal nothing and flag as before.
import shutil as _shutil
import time as _time

_all_boarded: set = set()
for _items in _load_boards().values():
    _all_boarded |= set(_items)
_board_known = bool(_all_boarded)          # empty/undecodable board => no heal
_healed: list = []
_HEAL_CAP = 5                              # blast-radius guard: mass-drift goes to a human
for cat in SHARED.iterdir():
    if cat.name.startswith("."):
        continue
    if cat.is_dir() and not any(cat.rglob("SKILL.md")):
        if _board_known and cat.name not in _all_boarded and len(_healed) < _HEAL_CAP:
            qdir = HERMES / "skills-archive" / ("_stub-quarantine-" + _time.strftime("%Y%m%d"))
            qdir.mkdir(parents=True, exist_ok=True)
            dest = qdir / cat.name
            _n = 2
            while dest.exists():
                dest = qdir / f"{cat.name}-{_n}"
                _n += 1
            _shutil.move(str(cat), str(dest))
            (qdir / f"MANIFEST-{dest.name}.md").write_text(
                f"# {dest.name} 空壳自愈归档（{_time.strftime('%Y-%m-%d %H:%M:%S')}）\n\n"
                f"- 原路径: {cat}\n"
                f"- 判定: off-board 纯 DESCRIPTION 空壳（无 SKILL.md；类目不在任何 board）\n"
                f"- 成因: 默认 home 同步（update/gateway/PM）allowlist=None fail-open，"
                f"每次重播 bundled DESCRIPTION；技能实体被 external 遮蔽永不定容\n"
                f"- 召回: mv {dest} {cat}\n",
                encoding="utf-8",
            )
            _healed.append(f"{cat.name} -> {dest}")
            continue
        problems.append(f"EMPTY stub category in shared: {cat.name}")
if _healed:
    print(f"self-heal: archived off-board DESCRIPTION-only stubs ({len(_healed)}):")
    for h in _healed:
        print(f"  - {h}")
    print("(reversible; restore via MANIFEST in skills-archive/_stub-quarantine-<date>)")

if problems:
    print(f"skill-board drift detected ({len(problems)} issues):")
    for p in problems:
        print(f"  - {p}")
    print("Fix: /usr/bin/python3 ~/.hermes/shared/skill-fence.py apply --profile <profile> (board=shared/profiles.yaml 单一事实源; 越界真目录进 skills-archive 可召回)")
    sys.exit(1)
# healthy: stay silent


# ---------------------------------------------------------------------------
# Tool inventory drift (merged 2026-08-05; baseline: devops/tool-inventory-baseline)
# ---------------------------------------------------------------------------
import subprocess

def _count(cmd, skip=0):
    try:
        out = subprocess.run(cmd, capture_output=True, text=True, timeout=60).stdout
        lines = [l for l in out.splitlines() if l.strip()]
        return max(0, len(lines) - skip)
    except Exception:
        return -1   # tool missing entirely -> flag

def _conda_envs():
    # 2026-12-16: 夜跑(launchd)PATH 无 conda(/opt/anaconda3/condabin)——skill-board 段
    # 修复后 tool 段首次真正执行会假阳性, 探针加候选安装位解析。
    exe = None
    try:
        import shutil as _sh
        exe = _sh.which("conda")
    except Exception:
        exe = None
    if not exe:
        for c in ("/opt/anaconda3/condabin/conda", "/opt/miniconda3/condabin/conda",
                  str(Path.home() / "miniconda3/condabin/conda"),
                  str(Path.home() / "anaconda3/condabin/conda")):
            if os.path.isfile(c):
                exe = c
                break
    if not exe:
        return -1
    try:
        out = subprocess.run([exe, "env", "list"], capture_output=True, text=True, timeout=60).stdout
        return len([l for l in out.splitlines()
                    if l.strip() and not l.startswith("#") and "/envs/" in l])
    except Exception:
        return -1

tool_problems = []

brew_leaves = _count(["brew", "leaves"])
npm_global  = _count(["npm", "ls", "-g", "--depth=0"], skip=1)
pipx_n      = _count(["pipx", "list", "--short"])
uv_n        = len([l for l in subprocess.run(["uv", "tool", "list"],
                   capture_output=True, text=True, timeout=60).stdout.splitlines()
                   if l and l[0].islower() and " " not in l.strip().split(" ")[0].strip("-")])
conda_n     = _conda_envs()

TOOL_EXPECTED = {
    "brew leaves (~135)": (brew_leaves, 135, 0.20),  # rebaselined 2026-12-06 (was 101 on 08-11; skill rebaselined to 123 on 11-09 but this script missed it; +12 since 11-09 = hack recon/AD + ops/cloud tooling)
    "npm global (~25)":  (npm_global, 25, 0.35),  # rebaselined 2026-09-02 (was 16; +9 agent-workflow CLIs: dsh/dsh-tui/openspec/codex-security/claude-code/open-code-review/gitlab-ci-local/corepack + claude-mem(Claude Code plugin, usage 2263) + cnpm(user 08-28 npmmirror))
    "pipx (22)":         (pipx_n, 22, 0.30),  # rebaselined 2026-12-06 (was 10; +12 = hack recon/AD: bloodhound netexec mitm6 dnsrecon dirsearch dirhunt droopescan paramspider wafw00f zizmor + git-filter-repo + tccli)
    "uv tools (6)":      (uv_n, 6, 0.50),  # rebaselined 2026-12-06 (was 3; hindsight-api-slim now lives under ~/.hermes/uv-tools (UV_TOOLS_DIR), not in default uv tool list; +4 = bilibili-cli cisco-ai-mcp-scanner velox-mcp-audit graphifyy)
    "conda envs (3)":    (conda_n, 3, 0.50),
}
for name, (actual, expected, tol) in TOOL_EXPECTED.items():
    if actual < 0:
        tool_problems.append(f"TOOL-CHECK-FAIL {name}: command missing")
        continue
    lo, hi = int(expected * (1 - tol)), int(expected * (1 + tol)) + 1
    if not (lo <= actual <= hi):
        tool_problems.append(f"TOOL-DRIFT {name}: actual={actual} expected~{expected}")

# banned re-installs (competing agent CLIs / credential risk surface)
BANNED = ["gemini-cli", "ironclaw", "zeroclaw", "flowise", "n8n", "nanobot"]
leaves_out = subprocess.run(["brew", "leaves"], capture_output=True, text=True, timeout=60).stdout
npm_out = subprocess.run(["npm", "ls", "-g", "--depth=0"], capture_output=True, text=True, timeout=60).stdout
for b in BANNED:
    if b in leaves_out or b in npm_out:
        tool_problems.append(f"BANNED-REINSTALL: {b} (see tool-inventory-baseline pruned list)")

if tool_problems:
    print(f"tool-inventory drift detected ({len(tool_problems)} issues):")
    for p in tool_problems:
        print(f"  - {p}")
    print("Fix: skill_view('devops:tool-inventory-baseline').")
    sys.exit(1)
