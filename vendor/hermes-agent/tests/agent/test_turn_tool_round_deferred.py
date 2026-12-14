"""Tests for the deferred-tool-call batch detector (Always-on P6)."""

from __future__ import annotations

from agent.turn_tool_round import _detect_deferred_tool_call


def _tool(content):
    return {"role": "tool", "content": content}


def _assistant():
    return {"role": "assistant", "content": "", "tool_calls": []}


def test_detects_marker_in_current_batch():
    messages = [
        {"role": "user", "content": "do it"},
        _assistant(),
        _tool('{"status":"deferred_approval","message":"... [deferred_tool_call:abc123]"}'),
    ]
    assert _detect_deferred_tool_call(messages) == "abc123"


def test_marker_before_assistant_boundary_is_ignored():
    messages = [
        _tool("old [deferred_tool_call:old1]"),
        _assistant(),
        _tool("plain result"),
    ]
    assert _detect_deferred_tool_call(messages) is None


def test_no_marker():
    messages = [_assistant(), _tool("ok"), _tool("done")]
    assert _detect_deferred_tool_call(messages) is None


def test_non_dict_messages_ignored():
    messages = [None, "junk", _assistant(), _tool("x [deferred_tool_call:id9]")]
    assert _detect_deferred_tool_call(messages) == "id9"
