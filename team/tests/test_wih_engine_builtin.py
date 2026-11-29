"""wih-secret-hunter 引擎同步守门（ARL-Next v1.3.0→v1.5.2 的 wih 目录差量）。

来源：增量调研报告 ``~/.hermes/shared/research/arl-next-delta-20261129/REPORT.md`` §8–§9
（卡 t_07fd0511）；对应上游提交 9ab0d505（内置四规则补齐，fix #75）与 426eaf49
（会话恒不信任环境代理与 netrc）。只做纯函数与会话对象级断言：不发包、不写宿主目录。
"""
from __future__ import annotations

import importlib.util
import re
import sys
from pathlib import Path
from types import ModuleType

REPO = Path(__file__).resolve().parents[2]
ENGINE = REPO / "team/skills/hack-team/wih-secret-hunter/scripts/wih_engine.py"
RULES = REPO / "team/skills/hack-team/wih-secret-hunter/scripts/wih_rules.yml"
# 规则文件里走内置提取分支的四条规则（id 固定，上游 rule_engine.py:67）
EXTRA_RULE_IDS = {"ip", "path", "domain_url", "ip_url"}


def _load() -> ModuleType:
    spec = importlib.util.spec_from_file_location("wih_engine_under_test", ENGINE)
    assert spec and spec.loader
    module = importlib.util.module_from_spec(spec)
    sys.modules[spec.name] = module
    spec.loader.exec_module(module)
    return module


def _engine(module: ModuleType, rules: list[tuple[str, re.Pattern | None]]) -> object:
    engine = module.WihRuleEngine(str(RULES))
    engine.rules = [{"id": rid, "compiled": compiled, "raw_pattern": ""} for rid, compiled in rules]
    engine.exclude_rules = []
    return engine


def test_builtin_ip_rule_extracts_addresses_and_rejects_lookalikes() -> None:
    module = _load()
    engine = _engine(module, [("ip", None)])
    text = "host 1.2.3.4 up, bogus 192.168.1.256 and 10.0.0.1. trailing, v6 2001:db8::1"
    assert engine.extract_from_text(text) == [("ip", "1.2.3.4"), ("ip", "10.0.0.1"), ("ip", "2001:db8::1")]


def test_builtin_path_and_url_rules_split_by_host_kind() -> None:
    module = _load()
    text = 'fetch("https://example.com/api/x?p=1). js "/static/app.js" http://10.0.0.5:8080/a)'
    path_engine = _engine(module, [("path", None)])
    assert path_engine.extract_from_text(text) == [("path", "/static/app.js")]
    domain_engine = _engine(module, [("domain_url", None)])
    assert domain_engine.extract_from_text(text) == [("domain_url", "https://example.com/api/x?p=1")]
    ip_engine = _engine(module, [("ip_url", None)])
    assert ip_engine.extract_from_text(text) == [("ip_url", "http://10.0.0.5:8080/a")]


def test_custom_pattern_takes_precedence_over_builtin_extraction() -> None:
    module = _load()
    engine = _engine(module, [("ip", re.compile(r"IP=(\d+\.\d+\.\d+\.\d+)"))])
    # 规则配了 pattern 时只走自定义正则，不再触发内置 IP 提取
    assert engine.extract_from_text("IP=9.9.9.9 and 1.2.3.4") == [("ip", "9.9.9.9")]


def test_default_rule_file_keeps_extra_rules_off() -> None:
    module = _load()
    engine = module.WihRuleEngine(str(RULES))
    active_extra = [r["id"] for r in engine.rules if r["id"] in EXTRA_RULE_IDS]
    assert active_extra == [], f"规则文件默认应关闭内置四规则，实际启用：{active_extra}"
    found = engine.extract_from_text('see 1.2.3.4 and "/static/app.js" https://example.com/a')
    assert not [k for k, _ in found if k in EXTRA_RULE_IDS]


def test_session_never_trusts_environment_proxies(monkeypatch) -> None:
    module = _load()
    monkeypatch.setenv("HTTP_PROXY", "http://dirty-proxy.invalid:1")
    monkeypatch.setenv("HTTPS_PROXY", "http://dirty-proxy.invalid:1")

    def build(proxy):
        hunter = object.__new__(module.WihSecretHunter)
        hunter.proxy = proxy
        hunter.headers = {"User-Agent": "wih-test"}
        return hunter._create_session()

    without_proxy = build(None)
    assert without_proxy.trust_env is False
    assert without_proxy.proxies == {}
    with_proxy = build("http://127.0.0.1:9")
    assert with_proxy.trust_env is False
    assert with_proxy.proxies == {"http": "http://127.0.0.1:9", "https": "http://127.0.0.1:9"}
