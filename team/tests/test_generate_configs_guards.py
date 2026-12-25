"""generate-configs.py 四项守门的契约：插件停用守门、预览模式保密、studio-skills 外部目录登记、
主动建议定时任务的开关显式写关。

前两项的验收探针与生成器同目录分发，这里驱动探针，并用变异对照证明探针测得出守门缺失
（机制存在不等于生效）。后两项是公开包独有的段落，直接在临时 home 里跑生成器断言。
生成器一律在临时 home 里跑，不读写真实的 ~/.hermes。
"""
from __future__ import annotations

import contextlib
import importlib.util
import io
from pathlib import Path
import subprocess
import sys
import tempfile
import textwrap

import yaml

SHARED = Path(__file__).resolve().parents[1] / "shared"
GENERATOR = SHARED / "generate-configs.py"
PLUGIN_GUARD_PROBE = SHARED / "generate-configs-plugin-guard-probe.py"
REDACTION_PROBE = SHARED / "generate-configs-preview-redaction-probe.py"

PROFILES_YAML = textwrap.dedent(
    """\
    profiles:
      p1:
        model: m
        plugins:
        - alpha
    shared_config: {}
    """
)


def _run_probe(probe: Path, generator: Path) -> int:
    result = subprocess.run(
        [sys.executable, str(probe), str(generator)],
        capture_output=True,
        text=True,
        timeout=120,
    )
    return result.returncode


def _mutated(old: str, new: str) -> Path:
    """写一份只改一处的生成器副本；原文必须恰好命中一处，否则变异落空。"""
    text = GENERATOR.read_text(encoding="utf-8")
    assert text.count(old) == 1, f"变异锚点命中 {text.count(old)} 处：{old[:50]}"
    path = Path(tempfile.mkdtemp(prefix="gen-mutant-")) / "generate-configs.py"
    path.write_text(text.replace(old, new), encoding="utf-8")
    return path


def _generate(generator: Path, home: Path, profiles_yaml: str = PROFILES_YAML) -> dict:
    """在临时 home 里以 --profile p1 跑一次生成器，返回落盘的 config.yaml。"""
    shared, profiles = home / "shared", home / "profiles"
    (profiles / "p1").mkdir(parents=True, exist_ok=True)
    shared.mkdir(parents=True, exist_ok=True)
    (shared / "profiles.yaml").write_text(profiles_yaml, encoding="utf-8")
    spec = importlib.util.spec_from_file_location("generate_configs_under_test", generator)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    module.HERMES_HOME, module.SHARED_DIR, module.PROFILES_DIR = home, shared, profiles
    if hasattr(module, "STUDIO_SKILLS_DEPLOY_DIR"):
        # 部署位与上面三个目录常量一样在导入时定型，改指向临时 home
        module.STUDIO_SKILLS_DEPLOY_DIR = str(home.joinpath("hermes-agent", "studio-skills"))
    module.load_env_common = lambda path: {}
    argv = sys.argv
    try:
        sys.argv = ["generate-configs.py", "--profile", "p1"]
        with contextlib.redirect_stdout(io.StringIO()):
            module.main()
    finally:
        sys.argv = argv
    return yaml.safe_load((profiles / "p1" / "config.yaml").read_text(encoding="utf-8"))


def test_probes_pass_on_shipped_generator():
    assert _run_probe(PLUGIN_GUARD_PROBE, GENERATOR) == 0
    assert _run_probe(REDACTION_PROBE, GENERATOR) == 0


def test_plugin_guard_probe_detects_removed_guard():
    # 对照：把停用对账去掉，探针必须转红
    mutant = _mutated("drops = plugin_enable_drops(existing_cfg, pcfg)", "drops = []")
    assert _run_probe(PLUGIN_GUARD_PROBE, mutant) != 0


def test_redaction_probe_detects_removed_redaction():
    # 对照：让逐行脱敏原样返回，探针必须转红
    mutant = _mutated(
        "def redact_line(line: str) -> str:\n",
        "def redact_line(line: str) -> str:\n    return line\n",
    )
    assert _run_probe(REDACTION_PROBE, mutant) != 0


def test_studio_skills_dir_registered_and_kept():
    home = Path(tempfile.mkdtemp(prefix="gen-studio-"))
    expected = str(home.joinpath("hermes-agent", "studio-skills"))
    assert _generate(GENERATOR, home)["skills"]["external_dirs"] == [expected]
    # 再生成一次不重复登记
    assert _generate(GENERATOR, home)["skills"]["external_dirs"] == [expected]


def test_studio_skills_registration_is_required():
    # 对照：登记段不生效时上面的断言测得出缺失
    home = Path(tempfile.mkdtemp(prefix="gen-studio-mutant-"))
    mutant = _mutated("if STUDIO_SKILLS_DEPLOY_DIR not in dirs:", "if False:")
    # 登记段关掉后键仍在、列表为空：对照断言看的是目录有没有进列表
    assert _generate(mutant, home)["skills"]["external_dirs"] == []


def test_cron_proactive_written_off_unless_declared():
    # 上游 v1.1.0 起 cron.proactive 未设即开；生成器只写覆盖项，不写这一项等于跟着上游默认走。
    # 断言的是字符串 'off'：不带引号的 off 会被 YAML 1.1 读成布尔假，上游虽然也当关处理，
    # 但读配置的人与工具会看成开关类型不对。
    home = Path(tempfile.mkdtemp(prefix="gen-cron-"))
    assert _generate(GENERATOR, home)["cron"] == {"proactive": "off"}
    # shared_config.cron 声明了别的键、没写 proactive：照抄并补上开关（每个变体用各自的临时 home——
    # 同一个 home 里换一份声明重跑，会被插件停用守门当成要冲掉已启用的插件而拒绝写入）
    shared_only = textwrap.dedent(
        """\
        profiles:
          p1:
            model: m
        shared_config:
          cron:
            wrap_response: true
        """
    )
    home = Path(tempfile.mkdtemp(prefix="gen-cron-shared-"))
    assert _generate(GENERATOR, home, shared_only)["cron"] == {"wrap_response": True, "proactive": "off"}
    # 档位自己的 cron 声明优先于 shared_config.cron，声明了 proactive 就以声明为准
    declared = textwrap.dedent(
        """\
        profiles:
          p1:
            model: m
            cron:
              proactive: 'on'
        shared_config:
          cron:
            wrap_response: true
        """
    )
    home = Path(tempfile.mkdtemp(prefix="gen-cron-declared-"))
    assert _generate(GENERATOR, home, declared)["cron"] == {"proactive": "on"}


def test_cron_proactive_emission_is_required():
    # 对照：把补默认值那一句去掉，上面的断言测得出缺失（段还在、开关没了）
    home = Path(tempfile.mkdtemp(prefix="gen-cron-mutant-"))
    mutant = _mutated('cron_cfg.setdefault("proactive", CRON_PROACTIVE)', "pass")
    assert _generate(mutant, home)["cron"] == {}
