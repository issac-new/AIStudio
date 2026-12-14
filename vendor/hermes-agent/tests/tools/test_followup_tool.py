"""Tests for tools/followup_tool.py — followup_manage tool surface (Always-on P3)."""

from __future__ import annotations

import json
from pathlib import Path
from unittest.mock import patch

import pytest


@pytest.fixture
def hermes_home(tmp_path, monkeypatch):
    home = tmp_path / ".hermes"
    home.mkdir()
    monkeypatch.setattr(Path, "home", lambda: tmp_path)
    monkeypatch.setenv("HERMES_HOME", str(home))
    from hermes_cli import goals

    goals._DB_CACHE.clear()
    yield home
    goals._DB_CACHE.clear()


ROUTE = {"platform": "telegram", "chat_id": "42"}


class TestParseDelay:
    @pytest.mark.parametrize("text,seconds", [
        ("30m", 1800), ("1h", 3600), ("2d", 172800), ("1w", 604800),
        ("in 45m", 2700), ("15s", 15), ("90", 5400),
    ])
    def test_parse(self, text, seconds):
        from tools.followup_tool import parse_delay

        assert parse_delay(text) == seconds

    @pytest.mark.parametrize("text", ["", "soon", "2 fortnights", "30 m extra"])
    def test_rejects(self, text):
        from tools.followup_tool import parse_delay

        with pytest.raises(ValueError):
            parse_delay(text)


class TestHandler:
    def test_create_list_cancel(self, hermes_home):
        from tools.followup_tool import _handler

        with patch("hermes_cli.followups.capture_route", return_value=ROUTE):
            created = json.loads(_handler({"action": "create", "prompt": "ping", "delay": "30m"},
                                          session_id="sess-1"))
        assert created["success"] is True
        fid = created["id"]

        listed = json.loads(_handler({"action": "list"}, session_id="sess-1"))
        assert listed["count"] == 1
        assert listed["followups"][0]["id"] == fid

        cancelled = json.loads(_handler({"action": "cancel", "id": fid}, session_id="sess-1"))
        assert cancelled["success"] is True

        listed2 = json.loads(_handler({"action": "list"}, session_id="sess-1"))
        assert listed2["followups"][0]["status"] == "cancelled"

    def test_create_without_route_fails_closed(self, hermes_home):
        from tools.followup_tool import _handler

        with patch("hermes_cli.followups.capture_route", return_value=None):
            out = json.loads(_handler({"action": "create", "prompt": "p", "delay": "1h"}, session_id="s"))
        assert out["success"] is False
        assert "路由" in out["error"] or "cronjob" in out["error"]

    def test_missing_session_fails(self):
        from tools.followup_tool import _handler

        out = json.loads(_handler({"action": "list"}, session_id=""))
        assert out["success"] is False

    def test_unknown_action(self, hermes_home):
        from tools.followup_tool import _handler

        out = json.loads(_handler({"action": "explode"}, session_id="s"))
        assert out["success"] is False
