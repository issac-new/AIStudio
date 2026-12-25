#!/usr/bin/env python3
"""
Hermes Agent 统一配置生成器 (精简模式)
============================================================
只输出 override 字段（~60行），其余靠 DEFAULT_CONFIG 自动补全。
api_key 等密钥用 ${VAR} 语法引用 .env 变量，由 _expand_env_vars() 展开。

读取:
  ~/.hermes/shared/.env.common     共享密钥/通用变量
  ~/.hermes/shared/profiles.yaml   profile 差异清单

生成:
  每个 profile 的 .env    (common + profile 专属)
  每个 profile 的 config.yaml (仅 override，保留 mcp_servers 等自动段)

用法:
  python3 generate-configs.py             # 生成全部
  python3 generate-configs.py --dry-run   # 预览不写入（.env 只列变量名，值不显示）
  python3 generate-configs.py --diff      # 显示与现有文件差异（.env 只报变量名的增删改，值不显示）
  python3 generate-configs.py --profile orchestrator  # 单个 profile
  写入前对账：现有 plugins.enabled 有、profiles.yaml 未声明的插件 → 拒绝写入该 profile（防静默停用）；
  确需停用加 --allow-plugin-drop。
  预览模式保密：--dry-run / --diff 的 stdout 不出现 .env 的值；config.yaml 只隐去键名像密钥、
  或值长得像密钥的行（引用 ${VAR} 的不是密钥，原样显示）。要看原值直接读文件。
============================================================
"""
import argparse
import os
import re
import sys
import yaml
import textwrap

def yaml_str_literal(dumper, data):
    """Custom string representer for YAML — use literal block style | for multiline."""
    if '\n' in data:
        return dumper.represent_scalar('tag:yaml.org,2002:str', data, style='|')
    return dumper.represent_scalar('tag:yaml.org,2002:str', data)

yaml.add_representer(str, yaml_str_literal)
import difflib
import json
from pathlib import Path

HERMES_HOME = Path(os.path.expanduser("~/.hermes"))
SHARED_DIR = HERMES_HOME / "shared"
PROFILES_DIR = HERMES_HOME / "profiles"
# studio-skills 共享根部署位（正本=仓 runtime/studio-skills，经 runtime-manifest 部署；
# 与 scripts/runtime/register-runtime.mjs 的 studioSkillsDeployDir 同一推导——manifest
# target ＋ studio-skills，不另立第二份路径定义）。
STUDIO_SKILLS_DEPLOY_DIR = str(HERMES_HOME / "hermes-agent" / "studio-skills")


def _resolve_disabled_skills_by_category(categories):
    """Expand category names (e.g. 'creative', 'media') into the concrete skill
    names living under each profile's ``skills/<category>/`` directory, so they
    can be written to config.yaml ``skills.disabled``.

    ``get_disabled_skill_names()`` (agent/skill_utils.py) reads
    ``skills.disabled`` as a flat list of *skill names* — it has no
    category-level notion — so we resolve categories to skill names here by
    scanning each profile's own ``skills/`` tree. Returns a list (deduped,
    order-stable). Empty if the profile has no skills dir.
    """
    if not isinstance(categories, list):
        return []
    # Called per-profile; the caller passes the profile dir via a closure
    # attribute set by generate_config_yaml. This keeps the helper pure-ish
    # while still reading from disk once per generation.
    skills_dir = getattr(_resolve_disabled_skills_by_category, "_skills_dir", None)
    if skills_dir is None or not skills_dir.exists():
        return []
    resolved = []
    seen = set()
    for cat in categories:
        if not isinstance(cat, str):
            continue
        cat_dir = skills_dir / cat
        if not cat_dir.is_dir():
            continue
        for entry in sorted(cat_dir.iterdir()):
            if entry.is_dir() and (entry / "SKILL.md").exists():
                name = entry.name
                if name not in seen:
                    seen.add(name)
                    resolved.append(name)
    return resolved


def _resolve_skills_by_category(skills_dir, categories):
    """Expand category names into concrete skill names under ``skills_dir``.

    Same expansion as the disabled-list helper but as a standalone function
    (profiles.yaml uses it for ``skills_enabled``). Missing categories are
    silently skipped — the config generator prints a coverage report at the
    end of each run so typos surface there.
    """
    if skills_dir is None or not skills_dir.exists() or not isinstance(categories, list):
        return []
    resolved = []
    seen = set()
    for cat in categories:
        if not isinstance(cat, str):
            continue
        cat_dir = skills_dir / cat
        if not cat_dir.is_dir():
            continue
        if (cat_dir / "SKILL.md").exists():
            # 顶层单例技能: 目录本身就是技能(无子技能) — 2026-08-18 补,
            # 此前只扫子目录, 单例类目(matplotlib/cognition-lattice 等)漏展开
            if cat not in seen:
                seen.add(cat)
                resolved.append(cat)
            continue
        for entry in sorted(cat_dir.iterdir()):
            if entry.is_dir() and (entry / "SKILL.md").exists():
                if entry.name not in seen:
                    seen.add(entry.name)
                    resolved.append(entry.name)
    return resolved


# Skills 收敛采用「允许列表」(skills_enabled) 而非「屏蔽列表」(skills_disabled)。
# 允许列表模式下，平台后续 bundle 的新技能不会悄悄出现在 worker 的技能清单里
# （屏蔽列表模式会，需人工追着屏蔽）。逐个 skill 名展开会导致 config.yaml 巨大，
# 因此允许列表整体进 extra.skills_enabled_by_category（config.yaml 里不存在的
# 键，对运行时零影响），config.yaml skills.disabled 只写未选中类目下的具体
# skill 名。
DEFAULT_UNSELECTED_CATEGORIES = ["creative", "media"]
# 全量类目（2026-07 基线，对应当前 bundle 的 22 个类目）。生成器启动时与磁盘
# 实际类目求差集并打印 PLATFORM-DRIFT 警告 —— 平台 bundle 新类目时提示人工
# 评审是否加入 ALL_CATEGORIES 及各 profile 的 skills_enabled。
ALL_CATEGORIES = [
    "apikey-image-gen", "apple", "autonomous-ai-agents", "computer-use",
    "creative", "cybersecurity", "data-science", "devops", "diagramming",
    "dogfood", "domain", "email", "gaming", "gifs", "github",
    "grok-image-to-video", "hermes-desktop-plugins", "hyperframes",
    "inference-sh", "markdown-viewer", "mcp", "media", "mlops",
    "note-taking", "productivity", "red-teaming", "remotion", "research",
    "smart-home", "social-media", "software-development", "yuanbao",
]


def _apply_skills_curation(profile_cfg, skills_dir, cfg, report):
    """Populate cfg["skills"]["disabled"] + cfg["extra"]["skills_enabled_by_category"]
    from profiles.yaml skills_enabled/skills_disabled declarations."""
    enabled_categories = profile_cfg.get("skills_enabled", [])
    disabled_categories = profile_cfg.get("skills_disabled", [])
    if not isinstance(enabled_categories, list):
        enabled_categories = []
    if not isinstance(disabled_categories, list):
        disabled_categories = []

    pinned = [s for s in profile_cfg.get("skills_pinned", []) if isinstance(s, str)]
    if enabled_categories:
        # 2026-08-18 重写: 未选中类目 = profile skills/ 磁盘顶层实际条目 ∪ ALL_CATEGORIES
        # 基线, 再减去 (enabled_categories ∪ skills_pinned ∪ skills_disabled)。
        # 旧实现只用硬编码 ALL_CATEGORIES 求差集, 对清单外的顶层目录(批量安装
        # 的科研包、agent 自建单例技能)是盲区 → 默认启用、漂入提示词索引。
        selected = set(
            _resolve_skills_by_category(skills_dir, enabled_categories)
        ) | set(pinned)
        unselected_categories = []
        if skills_dir is not None and skills_dir.exists():
            for e in sorted(skills_dir.iterdir()):
                if not e.is_dir() or e.name.startswith("."):
                    continue
                if e.name in enabled_categories or e.name in pinned \
                        or e.name in disabled_categories:
                    continue
                if e.name not in unselected_categories:
                    unselected_categories.append(e.name)
        for c in ALL_CATEGORIES:
            if c not in enabled_categories and c not in pinned \
                    and c not in disabled_categories and c not in unselected_categories:
                unselected_categories.append(c)
        unselected = _resolve_disabled_skills_by_category(unselected_categories)
        disabled = sorted(name for name in unselected if name not in selected)
        extra = cfg.setdefault("extra", {})
        extra["skills_enabled_by_category"] = enabled_categories
        extra["skills_pinned"] = pinned
        if disabled:
            cfg["skills"] = {"disabled": disabled}
        report["mode"] = "allowlist"
        report["enabled_categories"] = enabled_categories
        report["pinned"] = pinned
        report["enabled_skill_count"] = len(selected)
        report["disabled_count"] = len(disabled)
    elif disabled_categories:
        resolved = _resolve_disabled_skills_by_category(disabled_categories)
        if resolved:
            cfg["skills"] = {"disabled": sorted(resolved)}
        report["mode"] = "blocklist"
        report["enabled_categories"] = []
        report["enabled_skill_count"] = None
        report["disabled_count"] = len(resolved)
    else:
        report["mode"] = "none"
        report["enabled_categories"] = []
        report["enabled_skill_count"] = None
        report["disabled_count"] = 0
PROFILES_DIR = HERMES_HOME / "profiles"

# config.yaml 中自动管理的段，生成器保留不动
# 使用 list 而非 set 以保证输出顺序一致
PRESERVE_KEYS = ["mcp_servers", "platform_toolsets", "known_plugin_toolsets",
                 "onboarding", "updates", "_config_version", "clearances", "moa",
                 "_left_core_installed", "_left_core_scoped", "action_gate",
                 "hooks", "telemetry"]

# 主动建议定时任务的开关（上游 cron.proactive）的团队默认值。带引号是必须的：不带引号的 off
# 会被 YAML 1.1 读成布尔假。规格 2026-12-25-team-cron-proactive-off。
CRON_PROACTIVE = "off"


def load_env_common(path: Path) -> dict[str, str]:
    env = {}
    with open(path) as f:
        for line in f:
            line = line.strip()
            if not line or line.startswith("#"):
                continue
            if "=" in line:
                k, v = line.split("=", 1)
                env[k.strip()] = v.strip()
    return env


def load_profiles(path: Path) -> dict:
    with open(path) as f:
        return yaml.safe_load(f)


def generate_env(profile_name: str, profile_cfg: dict, common_env: dict) -> str:
    lines = [
        f"# === {profile_name} .env (auto-generated) ===",
        f"# Source: ~/.hermes/shared/.env.common + profiles.yaml",
        f"# DO NOT EDIT MANUALLY — edit shared files and re-run:",
        f"#   python3 ~/.hermes/shared/generate-configs.py",
        "",
        "# --- Shared (from .env.common) ---",
    ]
    for k in sorted(common_env.keys()):
        lines.append(f"{k}={common_env[k]}")
    lines.append("")
    extra = profile_cfg.get("env_extra", {})
    if extra:
        lines.append(f"# --- {profile_name} specific ---")
        for k in sorted(extra.keys()):
            lines.append(f"{k}={extra[k]}")
        lines.append("")
    return "\n".join(lines)


def generate_config_yaml(profile_name: str, profile_cfg: dict, existing_cfg: dict,
                         shared_config: dict = None) -> str:
    """Generate minimal config.yaml: only overrides + preserved auto-managed sections."""
    shared_config = shared_config or {}

    # Tell the category-expansion helper which profile's skills/ tree to scan.
    _resolve_disabled_skills_by_category._skills_dir = PROFILES_DIR / profile_name / "skills"

    # PLATFORM-DRIFT 哨兵：仅对声明了 skills_enabled 的 profile（即真正依赖
    # ALL_CATEGORIES 的）检查平台 bundle 类目变化；ALL_CATEGORIES 以 worker
    # profile 的完整 skills/ 树为基线，非 worker profile 目录缺类目属正常。
    skills_dir = PROFILES_DIR / profile_name / "skills"
    if skills_dir.exists() and profile_cfg.get("skills_enabled"):
        on_disk = sorted(
            e.name for e in skills_dir.iterdir()
            if e.is_dir() and not e.name.startswith(".")
        )
        # PLATFORM-DRIFT 哨兵：仅 worker（全量 skills 树）做磁盘对比；基线 worker
        # 之外缺类目属正常（各 profile 的 bundle 快照可能不同步）。
        is_full_tree_worker = "devops" in on_disk
        drift_new = [c for c in on_disk if c not in ALL_CATEGORIES]
        drift_gone = [c for c in ALL_CATEGORIES if c not in on_disk] if is_full_tree_worker else []
        if drift_new:
            print(f"  ⚠ PLATFORM-DRIFT {profile_name}: 磁盘出现未登记类目 {drift_new} —— "
                  f"默认被 allowlist 屏蔽，请评审是否加入 ALL_CATEGORIES / skills_enabled")
        if drift_gone:
            print(f"  ⚠ PLATFORM-DRIFT {profile_name}: ALL_CATEGORIES 中类目磁盘已不存在 {drift_gone} —— 请清理声明")

    shared = shared_config
    # Per-profile model override (e.g. hack profiles pinned to k3/custom:kimicode)
    # wins over shared_config.model; fall back to shared, then the built-in default.
    model_cfg = profile_cfg.get("model") or shared.get("model", {"default": "glm-5.3", "provider": "damoxing", "base_url": "${DAMOXING_BASE_URL}"})
    providers_cfg = shared.get("providers", {})
    custom_providers_cfg = shared.get("custom_providers", [])
    agent_cfg = shared.get("agent", {})
    terminal_cfg = shared.get("terminal", {})
    compression_cfg = shared.get("compression", {})
    memory_cfg = shared.get("memory", {})
    kanban_cfg = shared.get("kanban", {})
    display_cfg = shared.get("display", {})
    security_cfg = shared.get("security", {})
    approvals_cfg = shared.get("approvals", {})
    auxiliary_cfg = shared.get("auxiliary", {})

    cfg = {
        "model": model_cfg,
        "providers": providers_cfg,
        "custom_providers": custom_providers_cfg,
        "toolsets": profile_cfg.get("toolsets", []),
        "agent": agent_cfg if agent_cfg else {
            "max_turns": 90,
            "reasoning_effort": "ultra",
            "tool_use_enforcement": "auto",
            "task_completion_guidance": True,
            "parallel_tool_call_guidance": True,
            "environment_probe": False,
            "environment_hint": profile_cfg.get("environment_hint", ""),
        },
    }
    # When shared agent_cfg is used, inject per-profile environment_hint
    if agent_cfg and profile_cfg.get("environment_hint"):
        cfg["agent"]["environment_hint"] = profile_cfg["environment_hint"]
    cfg["terminal"] = terminal_cfg if terminal_cfg else {
        "backend": "local",
        "cwd": "~/hermes-docker-sandbox/workspace",
        "timeout": 180,
        "persistent_shell": True,
    }
    cfg["compression"] = compression_cfg if compression_cfg else {
        "enabled": True,
        "threshold": 0.5,
        "target_ratio": 0.2,
    }
    cfg["memory"] = memory_cfg if memory_cfg else {
        "memory_enabled": True,
        "user_profile_enabled": True,
        "provider": "hindsight",
    }
    cfg["kanban"] = {
        **(kanban_cfg if kanban_cfg else {
            "dispatch_in_gateway": True,
            "dispatch_interval_seconds": 60,
            "failure_limit": 2,
            "max_in_progress_per_profile": 2,
            "auto_decompose": False,
            "orchestrator_profile": "orchestrator",
        }),
        "default_assignee": profile_cfg.get("kanban", {}).get("default_assignee", ""),
    }
    cfg["display"] = display_cfg if display_cfg else {
        "skin": "daylight",
        "language": "zh",
        "personality": "kawaii",
    }
    cfg["security"] = security_cfg if security_cfg else {
        "redact_secrets": True,
        "tirith_enabled": True,
    }
    # Privacy settings (PII redaction) — passed through from shared_config
    privacy_cfg = shared.get("privacy", {})
    if privacy_cfg:
        cfg["privacy"] = privacy_cfg
    else:
        cfg["privacy"] = {"redact_pii": True}
    cfg["approvals"] = approvals_cfg if approvals_cfg else {
        "mode": "manual",
    }
    # cron 段必须显式写出主动建议定时任务的开关：上游 v1.1.0 起 cron.proactive 未设即开，
    # 本生成器只写覆盖项，不写这一项等于跟着上游默认走；而且重新生成时不在产物里的键会被冲掉，
    # 手补进 config.yaml 的会在下一次生成后丢失。profiles.yaml 里档位的 cron 声明优先，
    # 其次 shared_config.cron；两处都没写 proactive 时取 CRON_PROACTIVE。
    cron_cfg = dict(profile_cfg.get("cron") or shared.get("cron") or {})
    cron_cfg.setdefault("proactive", CRON_PROACTIVE)
    cfg["cron"] = cron_cfg
    # Auxiliary tasks (title/compression/session_search/web_extract/vision/approval):
    # REQUIRED for k3-main profiles — api.kimi.com/coding speaks Anthropic wire only,
    # aux defaulting to main provider → OpenAI-format → HTTP 404. Pin to damoxing.
    if auxiliary_cfg:
        cfg["auxiliary"] = auxiliary_cfg

    # Fallback chain (top-level list of {provider, model, base_url?, api_mode?}):
    # tried in order when the primary fails with rate-limit/overload/connection
    # errors. Per-profile override wins, else shared fallback, else empty.
    fallback_cfg = profile_cfg.get("fallback_providers", shared.get("fallback_providers", []))
    if fallback_cfg:
        cfg["fallback_providers"] = fallback_cfg

    # platforms
    api_cfg = profile_cfg.get("api_server", {})
    cfg["platforms"] = {}
    cfg["platforms"]["api_server"] = {"enabled": api_cfg.get("enabled", False)}
    if api_cfg.get("enabled"):
        cfg["platforms"]["api_server"]["extra"] = {
            "host": api_cfg.get("host", "127.0.0.1"),
            "port": api_cfg.get("port", 8650),
        }
    cfg["platforms"]["matrix"] = {"enabled": profile_cfg.get("matrix", {}).get("enabled", False)}
    email_cfg = profile_cfg.get("email", {})
    if email_cfg:
        cfg["platforms"]["email"] = {"enabled": email_cfg.get("enabled", True)}

    # plugins — enabled 是声明项（单一事实源 = profiles.yaml 的 plugins 列表）；disabled 与
    # auto_apply 等子键是产品自管项（`hermes plugins disable` / `auto-update` 直接写 config.yaml，
    # profiles.yaml 不声明），沿用现有配置。2026-12-04 根治：此前这里整体重写成
    # "disabled: [] + profiles.yaml 列表"，全量重生成会静默停用产品侧启用的插件。
    existing_plugins = existing_cfg.get("plugins")
    if not isinstance(existing_plugins, dict):
        existing_plugins = {}
    plugins_cfg = {
        "disabled": list(existing_plugins.get("disabled") or []),
        "enabled": list(profile_cfg.get("plugins") or []),
    }
    for _plugin_key, _plugin_value in existing_plugins.items():
        if _plugin_key not in plugins_cfg:
            plugins_cfg[_plugin_key] = _plugin_value
    cfg["plugins"] = plugins_cfg

    # gateway 段扩展: multiplex_profiles / multiplex_profile_allowlist 等
    # (profiles.yaml 各 profile 的 gateway_extra → 生成 config.yaml 的 gateway:)
    gw_extra = profile_cfg.get("gateway_extra") or {}
    if gw_extra:
        gw = cfg.setdefault("gateway", {})
        if not isinstance(gw, dict):
            gw = cfg["gateway"] = {}
        for k, v in gw_extra.items():
            gw[k] = v

    # Skills 收敛：支持两种声明（见 _apply_skills_curation 注释）：
    # - skills_enabled: 允许列表（推荐，抗平台新增技能静默渗入）
    # - skills_disabled: 屏蔽列表（旧模式，仅当未声明 skills_enabled 时生效）
    skills_report = {}
    _apply_skills_curation._existing_cfg = existing_cfg
    _apply_skills_curation(profile_cfg, _resolve_disabled_skills_by_category._skills_dir, cfg, skills_report)
    _apply_skills_curation._skills_report = skills_report
    # studio-skills 共享根注册（spec 2026-11-10-ekko-hermes-skill-store-unification）：
    # 必须在 _apply_skills_curation 之后注入 —— 该函数的 cfg["skills"] = {...} 是整体
    # 替换，先注入会被覆盖。external 平面不受 allowlist 收敛（hermes 既有语义：只读
    # 共享、本地同名优先），与 register-runtime 挂 pua/hermes-skills 同模式；此处为
    # 正通道（team 部署重写 config.yaml 后不丢），register-runtime 作本机补注通道。
    skills_sec = cfg.setdefault("skills", {})
    if not isinstance(skills_sec, dict):
        skills_sec = cfg["skills"] = {}
    dirs = skills_sec.setdefault("external_dirs", [])
    if STUDIO_SKILLS_DEPLOY_DIR not in dirs:
        dirs.append(STUDIO_SKILLS_DEPLOY_DIR)

    # action_gate（契约门禁）—— profiles.yaml 单一事实源发射（2026-11-19 根治被洗问题）
    if profile_cfg.get("action_gate"):
        cfg["action_gate"] = profile_cfg["action_gate"]

    # Preserve auto-managed sections from existing config
    for key in PRESERVE_KEYS:
        if key in existing_cfg:
            cfg[key] = existing_cfg[key]

    # Serialize with yaml — use block style for multiline strings
    return yaml.dump(cfg, default_flow_style=False, sort_keys=False, allow_unicode=True, width=120, default_style=None)


def plugin_enable_drops(existing_cfg: dict, profile_cfg: dict) -> list:
    """现有 config.yaml 的 plugins.enabled 里有、profiles.yaml 的 plugins 列表里没有的插件名。

    非空 = 本次重生成会把这些插件静默停用。产品侧（`hermes plugins enable/install`、
    left-core 迁移）直接写各 profile 的 config.yaml，不经过 profiles.yaml；没有这道对账时，
    一次全量重生成就能把微信这类平台插件整体冲掉（2026-12-03 18:42 实例）。"""
    existing_plugins = existing_cfg.get("plugins")
    existing_enabled = existing_plugins.get("enabled") if isinstance(existing_plugins, dict) else None
    if not isinstance(existing_enabled, list):
        return []
    declared = profile_cfg.get("plugins") or []
    return sorted(str(name) for name in existing_enabled if name not in declared)


# ── 预览模式的保密（2026-12-04）───────────────────────────────────────────────
# 来源：--diff 曾按 3 行上下文打印 .env，相邻的密码行进了会话记录；--dry-run 更是整份打印 .env。
# 约束：预览模式的 stdout 不出现 .env 的值（--diff 只报变量名的增删改，--dry-run 只列变量名）；
# config.yaml 只隐去"键名像密钥"或"值长得像密钥"的行。生成器不提供看原值的旁路开关。
WITHHELD = "<withheld>"
_SECRET_KEY_TOKENS = frozenset((
    "key", "token", "secret", "password", "passwd", "pwd", "credential", "credentials",
    "auth", "cookie", "dsn", "private"))
_SECRET_VALUE_RE = re.compile(
    r"\b(?:sk|pk|rk|ghp|gho|xox[abp])[-_][A-Za-z0-9]{16,}|\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}")
_ENV_REF_RE = re.compile(r"^['\"]?\$\{[A-Za-z_][A-Za-z0-9_]*\}['\"]?$")
_YAML_SCALAR_RE = re.compile(r"^(?P<prefix>\s*-?\s*)(?P<key>[A-Za-z_][\w.-]*)(?P<sep>\s*:\s*)(?P<value>.+?)\s*$")


def looks_secret_key(key: str) -> bool:
    """键名按 _ - . 切词，含密钥词即密钥项；max_tokens、tokenizer 之类不算。"""
    return any(tok in _SECRET_KEY_TOKENS for tok in re.split(r"[_\-.]+", key.lower()))


def redact_line(line: str) -> str:
    """config.yaml 的一行：键名像密钥、或值本身像密钥时，值换成 WITHHELD。"""
    m = _YAML_SCALAR_RE.match(line)
    if not m or not m.group("value") or _ENV_REF_RE.match(m.group("value")):
        return line
    if looks_secret_key(m.group("key")) or _SECRET_VALUE_RE.search(m.group("value")):
        return f"{m.group('prefix')}{m.group('key')}{m.group('sep')}{WITHHELD}"
    return line


def redact_text(text: str) -> str:
    """整份 config.yaml 逐行过 redact_line；保留原有的行尾换行形态。"""
    out = "\n".join(redact_line(line) for line in text.splitlines())
    return out + "\n" if text.endswith("\n") else out


def env_withheld(text: str) -> str:
    """.env 全文预览：赋值行只留 `名=<withheld>`，注释与空行不显示内容（注释里也可能写过密钥）。"""
    lines = []
    for line in text.splitlines():
        name, sep, _ = line.partition("=")
        if sep and name.strip() and not name.lstrip().startswith("#"):
            lines.append(f"{name}={WITHHELD}")
        else:
            lines.append("#" if line.strip().startswith("#") else "")
    return "\n".join(lines)


def env_names_diff(old_text: str, new_text: str) -> list:
    """.env 差异，只报变量名：`~ 名`=值变了、`+ 名`=新增、`- 名`=删除；注释与空行的变化只报行数。"""
    def parse(text):
        pairs, noise = {}, 0
        for line in text.splitlines():
            stripped = line.strip()
            if not stripped or stripped.startswith("#"):
                noise += 1
            elif "=" in line:
                name, _, value = line.partition("=")
                pairs[name.strip()] = value
        return pairs, noise
    old, old_noise = parse(old_text)
    new, new_noise = parse(new_text)
    out = [f"  ~ {name}" for name in new if name in old and old[name] != new[name]]
    out += [f"  + {name}" for name in new if name not in old]
    out += [f"  - {name}" for name in old if name not in new]
    if old_noise != new_noise:
        out.append(f"  ~ 注释与空行由 {old_noise} 行变为 {new_noise} 行")
    return out


def main():
    parser = argparse.ArgumentParser(description="Hermes Agent unified config generator")
    parser.add_argument("--dry-run", action="store_true", help="Print to stdout")
    parser.add_argument("--diff", action="store_true", help="Show diff with existing files")
    parser.add_argument("--profile", help="Generate only this profile")
    parser.add_argument("--allow-plugin-drop", action="store_true",
                        help="写入模式下允许重生成停用现有 plugins.enabled 里 profiles.yaml 未声明的插件（默认拒绝写入该 profile）")
    args = parser.parse_args()
    refused = []

    common_env = load_env_common(SHARED_DIR / ".env.common")
    profiles_data = load_profiles(SHARED_DIR / "profiles.yaml")
    profiles = profiles_data.get("profiles", {})

    if args.profile:
        if args.profile not in profiles:
            print(f"Error: profile '{args.profile}' not found in profiles.yaml")
            sys.exit(1)
        profiles = {args.profile: profiles[args.profile]}

    for pname, pcfg in profiles.items():
        profile_dir = PROFILES_DIR / pname
        if not profile_dir.exists():
            print(f"  ⚠ {pname}: profile dir missing, skipping")
            continue

        env_content = generate_env(pname, pcfg, common_env)

        # Read existing config to preserve auto-managed sections
        cfg_path = profile_dir / "config.yaml"
        existing_cfg = {}
        if cfg_path.exists():
            try:
                existing_cfg = yaml.safe_load(cfg_path.read_text()) or {}
            except Exception:
                pass

        drops = plugin_enable_drops(existing_cfg, pcfg)
        if drops:
            advice = (f"plugins.enabled 现有 {drops} 不在 profiles.yaml 的 profiles.{pname}.plugins 里，"
                      f"重生成会把它们静默停用；先补进 profiles.yaml，或显式 --allow-plugin-drop")
            if not (args.dry_run or args.diff or args.allow_plugin_drop):
                print(f"  ✗ {pname}: 拒绝写入 — {advice}")
                refused.append(pname)
                continue
            print(f"  ⚠ {pname}: {'将停用插件' if args.allow_plugin_drop else '预览：写入将停用插件'} — {advice}")

        # DAMOXING_CONTEXT_LENGTH is a string in .env, needs int conversion
        # We use a placeholder and fix it after yaml dump
        shared_cfg = profiles_data.get("shared_config", {})
        cfg_content = generate_config_yaml(pname, pcfg, existing_cfg, shared_config=shared_cfg)
        # Fix: ${DAMOXING_CONTEXT_LENGTH} as int — yaml.safe_load won't expand it,
        # and _expand_env_vars only processes strings. So we keep it as a string
        # reference; Hermes' _expand_env_vars will expand it to the string "1048576",
        # and the provider code does int() on context_length. To be safe, just
        # hardcode the numeric value since it's not a secret.
        cfg_content = cfg_content.replace(
            'context_length: int("${DAMOXING_CONTEXT_LENGTH}")',
            'context_length: 1048576'
        )

        env_path = profile_dir / ".env"

        if args.diff:
            # 预览不泄露：.env 只报变量名，config.yaml 两侧先隐去密钥项的值再比较（见文件头）
            print(f"\n{'='*60}")
            print(f"  {pname} — .env diff（只报变量名，值不显示）:")
            print(f"{'='*60}")
            old_env = env_path.read_text() if env_path.exists() else ""
            env_changes = env_names_diff(old_env, env_content)
            print("\n".join(env_changes) if env_changes else "  (no changes)")

            print(f"\n{'='*60}")
            print(f"  {pname} — config.yaml diff（密钥项的值不显示）:")
            print(f"{'='*60}")
            old_cfg = redact_text(cfg_path.read_text() if cfg_path.exists() else "")
            diff = list(difflib.unified_diff(
                old_cfg.splitlines(keepends=True),
                redact_text(cfg_content).splitlines(keepends=True),
                fromfile=str(cfg_path),
                tofile="(generated)",
            ))
            # Truncate huge diffs
            diff_text = "".join(diff)
            if len(diff_text) > 5000:
                print(diff_text[:5000])
                print(f"\n  ... ({len(diff_text)-5000} more chars truncated)")
            else:
                print(diff_text if diff_text else "  (no changes)")

        elif args.dry_run:
            # 预览不泄露：.env 只列变量名，config.yaml 隐去密钥项的值（见文件头）
            print(f"\n{'='*60}")
            print(f"  {pname} .env ({len(env_content)} bytes，值不显示):")
            print(f"{'='*60}")
            print(env_withheld(env_content))
            print(f"\n{'='*60}")
            print(f"  {pname} config.yaml ({len(cfg_content)} bytes，密钥项的值不显示):")
            print(f"{'='*60}")
            print(redact_text(cfg_content).rstrip("\n"))

        else:
            env_path.write_text(env_content)
            cfg_path.write_text(cfg_content)
            print(f"  ✓ {pname}: .env ({len(env_content)}B), config.yaml ({len(cfg_content)}B)")

        # Skills 收敛覆盖报告（所有模式都打印，供人工核对）
        skills_report = getattr(_apply_skills_curation, "_skills_report", None)
        if skills_report and skills_report.get("mode") != "none":
            print(f"    skills: mode={skills_report['mode']}"
                  f" enabled={skills_report.get('enabled_skill_count')}"
                  f" disabled={skills_report.get('disabled_count')}")

    if not args.dry_run and not args.diff:
        print(f"\n✅ Done. {len(profiles)} profiles generated.")
        print(f"   Source: {SHARED_DIR}/.env.common + {SHARED_DIR}/profiles.yaml")
        print(f"   Restart gateway: hermes -p orchestrator gateway run --replace")
        _check_model_change_and_prompt_evals(profiles_data)

    if refused:
        print(f"\n❌ {len(refused)} 个 profile 被拒绝写入（插件启用项会被冲掉）: {', '.join(refused)}")
        sys.exit(1)


def _check_model_change_and_prompt_evals(profiles_data: dict) -> None:
    """模型变更检测 + Evals 提示（2026-08-27，来源 AI Native SDLC Playbook GAP-4 落地）。

    对比本次生成前的模型快照与生成后的实际模型；发生变化则：
      1. 打印醒目告警（换模型后必须先跑 _shared/evals/baseline.md 10 题回归）
      2. 在 swarm 板建一张 [evals-required] 提醒卡（assignee=orchestrator）
    只读对比 + 建卡，不阻塞生成流程（evals 通过线 8/10 的强制门在提醒卡里由
    orchestrator 执行，本脚本不做模型调用）。
    """
    snapshot_path = SHARED_DIR / ".model-snapshot.json"

    def _collect_models(data: dict) -> dict:
        out = {}
        shared_model = (data.get("shared_config") or {}).get("model")
        for name, cfg in (data.get("profiles") or {}).items():
            if isinstance(cfg, dict):
                out[name] = cfg.get("model") or shared_model or "default"
        return out

    current = _collect_models(profiles_data)
    previous = None
    if snapshot_path.exists():
        try:
            import json
            previous = json.loads(snapshot_path.read_text()).get("models")
        except Exception:
            previous = None

    # 写新快照（幂等：内容相同则不重写）
    import json
    new_snap = json.dumps({"models": current}, ensure_ascii=False, indent=1)
    try:
        if snapshot_path.read_text() != new_snap + "\n":
            snapshot_path.write_text(new_snap + "\n")
    except FileNotFoundError:
        snapshot_path.write_text(new_snap + "\n")

    if previous is None:
        print("  ℹ️ 模型快照初始化（首次运行，不触发 evals 提醒）")
        return

    # GAP-4 判定修正（2026-09-26，t_evals179043484 误触发事故）：新增/移除 profile
    # 不是换模型——[已移除] 邀请链路 onboarding（含冒烟测试）会临时注入 family-child-*
    # 条目再清理，旧逻辑 previous.get(p)=None 把它误判为 "None → aim" 并建
    # [evals-required] 卡。只有快照中既有 profile 的 model 值变化才触发回归。
    changed = {
        p: (previous.get(p), m)
        for p, m in current.items()
        if p in previous and previous[p] != m
    }
    added = sorted(p for p in current if p not in previous)
    removed = sorted(p for p in previous if p not in current)
    if added:
        print(f"  ℹ️ 新增 profile（非模型变更，不触发 evals）: {', '.join(added)}")
    if removed:
        print(f"  ℹ️ 移除 profile（非模型变更，不触发 evals）: {', '.join(removed)}")
    if added and removed:
        print("  ⚠️ 同时有增删——若为改名迁移请人工确认是否伴随模型切换")
    if not changed:
        return

    print("\n" + "!" * 60)
    print("⚠️  检测到模型变更 —— 投产前必须先跑换模型 Evals 回归！")
    for p, (old, new) in sorted(changed.items()):
        print(f"   {p}: {old} → {new}")
    print("   基准集: ~/.hermes/profiles/_shared/evals/baseline.md（题数与通过线以该文件现行口径为准）")
    print("!" * 60 + "\n")

    # 建 [evals-required] 提醒卡（best-effort，失败不阻塞）
    try:
        import sqlite3, time
        db = HERMES_HOME / "kanban" / "boards" / "swarm" / "kanban.db"
        con = sqlite3.connect(str(db), timeout=5)
        task_id = f"t_evals{int(time.time())}"[:16]
        detail = "\n".join(f"- {p}: {o} → {n}" for p, (o, n) in sorted(changed.items()))
        body = (
            "## [evals-required] 模型变更后强制回归\n\n"
            f"变更明细:\n{detail}\n\n"
            "按 _shared/evals/baseline.md 基准（delegate_task 并行），"
            "题数与通过线以该文件现行口径为准；任一题编造数据直接不通过。"
            "结果回帖本卡。来源: generate-configs.py 自动检测（Playbook GAP-4）。"
        )
        con.execute(
            "INSERT INTO tasks (id, title, body, status, assignee, priority, created_at) "
            "VALUES (?, ?, ?, 'ready', 'orchestrator', 25, ?)",
            (task_id, "[evals-required] 换模型回归（自动生成）", body, int(time.time())),
        )
        con.commit()
        con.close()
        print(f"  📋 已建提醒卡: swarm/{task_id}")
    except Exception as e:
        print(f"  ⚠️ 建卡失败（不阻塞生成）: {e}")


if __name__ == "__main__":
    main()
