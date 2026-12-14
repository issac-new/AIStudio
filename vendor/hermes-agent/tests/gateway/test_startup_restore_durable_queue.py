"""Durable startup-restore queue (t_20261203).

A gateway death while the startup-restore gate was closed used to evaporate every
queued inbound (in-memory list) even though the platform adapter had already
acknowledged delivery — the 2026-12-03 incident lost a 142-char WeChat DM that
way. These tests pin the disk mirror: queue→append, drain→remove, boot→reload,
plus age GC and the anonymous (no message_id) key path.
"""

from __future__ import annotations

import time

import pytest

from gateway.config import Platform
from gateway.platforms.event import MessageEvent
from gateway.session import SessionSource
import gateway.run_startup as rs


@pytest.fixture(autouse=True)
def _tmp_hermes_home(tmp_path, monkeypatch):
    monkeypatch.setenv("HERMES_HOME", str(tmp_path))
    yield tmp_path


def _event(text: str = "hello", message_id: str | None = "m-1", chat: str = "chat-1") -> MessageEvent:
    return MessageEvent(
        text=text,
        user_id="u1",
        user_name="Mom",
        source=SessionSource(platform=Platform("local"), chat_id=chat, user_id="u1"),
        raw_message={"message_id": message_id, "item_list": [{"type": 1, "text_item": {"text": text}}]},
        message_id=message_id,
    )


class _FakeRunner:
    """Just enough `self` for the mixin's queue/drain bookkeeping methods."""


def test_queue_persists_and_boot_reloads():
    runner = _FakeRunner()
    GatewayStartupMixin = rs.GatewayStartupMixin
    GatewayStartupMixin._queue_startup_restore_event(runner, _event("妈妈的消息", "m-9"))
    assert len(runner._startup_restore_queue) == 1
    # Boot-time reload (fresh runner "process") sees the persisted record.
    reloaded = rs.load_persisted_restore_queue()
    assert len(reloaded) == 1
    assert reloaded[0].text == "妈妈的消息"
    assert reloaded[0].message_id == "m-9"
    assert reloaded[0].source.chat_id == "chat-1"
    assert reloaded[0].raw_message == {"message_id": "m-9", "item_list": [{"type": 1, "text_item": {"text": "妈妈的消息"}}]}


def test_remove_after_settle_clears_disk():
    ev = _event(message_id="m-2")
    rs.persist_restore_queue_append(ev)
    assert rs.load_persisted_restore_queue()
    rs.persist_restore_queue_remove(ev)
    assert rs.load_persisted_restore_queue() == []


def test_anonymous_event_key_is_stable():
    ev = MessageEvent(text="anon", source=SessionSource(platform=Platform("local"), chat_id="c9"))
    assert ev.message_id is None
    rs.persist_restore_queue_append(ev)
    assert len(rs.load_persisted_restore_queue()) == 1
    # A structurally identical event resolves to the same key → remove works.
    twin = MessageEvent(text="anon", source=SessionSource(platform=Platform("local"), chat_id="c9"))
    rs.persist_restore_queue_remove(twin)
    assert rs.load_persisted_restore_queue() == []


def test_aged_records_are_gcd():
    ev = _event(message_id="m-old")
    rs.persist_restore_queue_append(ev)
    path = rs._restore_queue_path()
    line = path.read_text().splitlines()[0]
    import json as _json
    rec = _json.loads(line)
    rec["queued_at"] = time.time() - (rs._RESTORE_QUEUE_MAX_AGE_SECONDS + 3600)
    path.write_text(_json.dumps(rec) + "\n")
    assert rs.load_persisted_restore_queue() == []


def test_unserializable_raw_message_degrades_to_none():
    class _Opaque:
        pass
    ev = MessageEvent(text="t", source=SessionSource(platform=Platform("local"), chat_id="c"),
                      raw_message=_Opaque(), message_id="m-3")
    rec = rs._serialize_restore_event(ev)
    assert rec is not None and rec["raw_message"] is None
