"""Tests for agent/memory_dreaming.py — idle cross-session consolidation (Always-on P5)."""

from __future__ import annotations

import pytest

from agent.memory_dreaming import (
    DREAM_BACKOFF_BASE_SECONDS, DREAM_BACKOFF_MAX_SECONDS, DREAM_FAIL_COUNT_META_KEY,
    DREAM_META_KEY, DREAM_MIN_INTERVAL_SECONDS, DREAM_RETRY_META_KEY, run_dreaming,
)


class FakeDB:
    def __init__(self):
        self.meta: dict[str, str] = {}

    def get_meta(self, key):
        return self.meta.get(key)

    def set_meta(self, key, value):
        self.meta[key] = value


class FakeProvider:
    def __init__(self, reflect_text="stable insight", consolidate=False):
        self.reflect_text = reflect_text
        self.calls: list[tuple[str, dict]] = []
        self.initialized = None
        self.shutdown_called = False
        self._bank_id = "bank-1"
        if consolidate:
            assert hasattr(self, "_run_hindsight_operation")

    def initialize(self, **kwargs):
        self.initialized = kwargs

    def handle_tool_call(self, name, args, **kwargs):
        self.calls.append((name, dict(args)))
        if name == "hindsight_reflect":
            return self.reflect_text
        if name == "hindsight_retain":
            return "Memory stored successfully."
        raise AssertionError(f"unexpected tool {name}")

    def shutdown(self):
        self.shutdown_called = True


class ConsolidatingProvider(FakeProvider):
    def _run_hindsight_operation(self, fn):
        class Client:
            def aconsolidate(self, bank_id):
                Client.bank = bank_id
                return {"ok": True}

        return fn(Client())


@pytest.fixture(autouse=True)
def _env(monkeypatch):
    monkeypatch.setenv("HERMES_MEMORY_DREAMING", "1")
    yield


def test_dream_retains_with_tag_and_stamps_budget():
    db = FakeDB()
    provider = FakeProvider()
    result = run_dreaming(now=10_000_000, db=db, provider=provider)
    assert result["dreamed"] is True
    assert result["retained_chars"] == len("stable insight")
    assert db.meta[DREAM_META_KEY] == "10000000"
    names = [n for n, _ in provider.calls]
    assert names == ["hindsight_reflect", "hindsight_retain"]
    retain_args = dict(provider.calls)["hindsight_retain"]
    assert retain_args["tags"] == ["dream"]
    assert retain_args["context"] == "dreaming"
    # provider 由调用方传入：不 shutdown（由调用方管理）
    assert provider.shutdown_called is False


def test_budget_skips_within_24h():
    db = FakeDB()
    db.meta[DREAM_META_KEY] = str(1_000_000)
    provider = FakeProvider()
    result = run_dreaming(now=1_000_000 + DREAM_MIN_INTERVAL_SECONDS - 1, db=db, provider=provider)
    assert result == {"dreamed": False, "reason": "budget"}
    assert provider.calls == []


def test_force_bypasses_budget():
    db = FakeDB()
    db.meta[DREAM_META_KEY] = str(1_000_000)
    result = run_dreaming(now=1_000_001, db=db, provider=FakeProvider(), force=True)
    assert result["dreamed"] is True


def test_empty_reflect_does_not_retain_or_stamp():
    db = FakeDB()
    provider = FakeProvider(reflect_text="No relevant memories found.")
    result = run_dreaming(now=10_000_000, db=db, provider=provider)
    assert result == {"dreamed": False, "reason": "empty"}
    assert [n for n, _ in provider.calls] == ["hindsight_reflect"]
    assert DREAM_META_KEY not in db.meta


def test_disabled_env(monkeypatch):
    monkeypatch.setenv("HERMES_MEMORY_DREAMING", "off")
    result = run_dreaming(now=1, db=FakeDB(), provider=FakeProvider())
    assert result == {"dreamed": False, "reason": "disabled"}


def test_no_provider_configured(monkeypatch):
    monkeypatch.setattr("agent.memory_dreaming._active_provider_name", lambda: None)
    result = run_dreaming(now=DREAM_MIN_INTERVAL_SECONDS + 1, db=FakeDB())
    assert result == {"dreamed": False, "reason": "no-provider"}


def test_consolidate_called_when_supported():
    db = FakeDB()
    result = run_dreaming(now=10_000_000, db=db, provider=ConsolidatingProvider())
    assert result["dreamed"] is True
    assert result["consolidated"] is True


def test_reflect_exception_is_fail_soft():
    class Broken(FakeProvider):
        def handle_tool_call(self, name, args, **kwargs):
            raise RuntimeError("backend down")

    result = run_dreaming(now=10_000_000, db=FakeDB(), provider=Broken())
    assert result == {"dreamed": False, "reason": "reflect-failed"}


class BrokenProvider(FakeProvider):
    def handle_tool_call(self, name, args, **kwargs):
        raise RuntimeError("backend down")


def test_failure_stamps_backoff_and_skips_until_retry_at():
    # 2026-12-05 N38-19：此前失败不盖章，每个空闲拍（约 2 小时）把全部档位重试一遍。
    db = FakeDB()
    first = run_dreaming(now=10_000_000, db=db, provider=BrokenProvider())
    assert first == {"dreamed": False, "reason": "reflect-failed"}
    assert float(db.meta[DREAM_RETRY_META_KEY]) == 10_000_000 + DREAM_BACKOFF_BASE_SECONDS
    assert db.meta[DREAM_FAIL_COUNT_META_KEY] == "1"
    provider = FakeProvider()
    assert run_dreaming(now=10_000_000 + 60, db=db, provider=provider) == {"dreamed": False, "reason": "backoff"}
    assert provider.calls == []


def test_backoff_doubles_and_caps():
    db = FakeDB()
    now = 10_000_000
    delays = []
    for _ in range(6):
        run_dreaming(now=now, db=db, provider=BrokenProvider())
        delays.append(float(db.meta[DREAM_RETRY_META_KEY]) - now)
        now += DREAM_BACKOFF_MAX_SECONDS + 1
    assert delays == [6 * 3600, 12 * 3600, 24 * 3600, 48 * 3600, 72 * 3600, 72 * 3600]


def test_empty_reflect_backs_off_without_stamping_budget():
    db = FakeDB()
    provider = FakeProvider(reflect_text="No relevant memories found.")
    assert run_dreaming(now=10_000_000, db=db, provider=provider) == {"dreamed": False, "reason": "empty"}
    assert DREAM_META_KEY not in db.meta
    assert float(db.meta[DREAM_RETRY_META_KEY]) == 10_000_000 + DREAM_BACKOFF_BASE_SECONDS


def test_success_resets_backoff():
    db = FakeDB()
    run_dreaming(now=10_000_000, db=db, provider=BrokenProvider())
    later = 10_000_000 + DREAM_BACKOFF_BASE_SECONDS
    assert run_dreaming(now=later, db=db, provider=FakeProvider())["dreamed"] is True
    assert db.meta[DREAM_FAIL_COUNT_META_KEY] == "0"
    assert db.meta[DREAM_RETRY_META_KEY] == "0"
    assert db.meta[DREAM_META_KEY] == str(later)


def test_owned_provider_gets_wider_reflect_timeout(monkeypatch):
    import sys
    import types

    import agent.memory_dreaming as module

    loaded = FakeProvider()
    loaded._timeout = 120
    fake_plugins = types.ModuleType("plugins")
    fake_memory = types.ModuleType("plugins.memory")
    fake_memory.load_memory_provider = lambda name, register_skills=False: loaded
    monkeypatch.setitem(sys.modules, "plugins", fake_plugins)
    monkeypatch.setitem(sys.modules, "plugins.memory", fake_memory)
    monkeypatch.setattr(module, "_active_provider_name", lambda: "hindsight")
    monkeypatch.setenv("HERMES_MEMORY_DREAMING_TIMEOUT", "900")
    assert run_dreaming(now=10_000_000, db=FakeDB())["dreamed"] is True
    assert loaded._timeout == 900
    assert loaded.shutdown_called is True


def test_caller_owned_provider_timeout_is_untouched():
    provider = FakeProvider()
    provider._timeout = 120
    assert run_dreaming(now=10_000_000, db=FakeDB(), provider=provider)["dreamed"] is True
    assert provider._timeout == 120
