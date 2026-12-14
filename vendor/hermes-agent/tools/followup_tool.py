"""Follow-up 工具：agent 给自己设定时提醒，到期唤醒原会话（Always-on Agents P3）。

与 ``cronjob_manage`` 的分工（写入工具描述，防模型混用）：
- cron：用户日程/周期任务，在新 cron 会话中执行，结果投递回来源聊天；
- follow-up：agent 自设的一次性跟进（“一小时后检查对方是否回复”），到期把提醒
  注入**原会话**继续（transcript 上下文不丢）。

存储与状态机在 ``hermes_cli/followups.py``；注入 watcher 在 ``gateway/run_followups.py``。
"""

from __future__ import annotations

import json
import re
from typing import Any, Optional

from tools.registry import registry, tool_error

FOLLOWUP_SCHEMA = {
    "name": "followup_manage",
    "description": (
        "Set a one-shot reminder that wakes this same conversation later. "
        "Unlike cronjob_manage (fresh isolated session), context is preserved. "
        "Use for 'remind me / check back in N minutes' self-scheduled follow-ups. "
        "Actions: create (prompt + delay), list, cancel (id)."
    ),
    "parameters": {
        "type": "object",
        "properties": {
            "action": {
                "type": "string",
                "enum": ["create", "list", "cancel"],
                "description": "create|list|cancel",
            },
            "prompt": {
                "type": "string",
                "description": "create: the reminder text injected into this conversation when due.",
            },
            "delay": {
                "type": "string",
                "description": "create: delay from now, e.g. '30m', '1h', '2d', 'in 45m' (60s..30d).",
            },
            "id": {
                "type": "string",
                "description": "cancel: follow-up id returned by create/list.",
            },
        },
        "required": ["action"],
    },
}

_UNIT_SECONDS = {"s": 1, "m": 60, "h": 3600, "d": 86400, "w": 604800}
_DELAY_RE = re.compile(r"^\s*(?:in\s+)?(\d+(?:\.\d+)?)\s*([smhdw])\s*$", re.IGNORECASE)


def parse_delay(text: str) -> float:
    """'30m' / 'in 2h' / '1d' → 秒；纯数字按分钟；非法抛 ValueError。"""
    raw = (text or "").strip()
    if not raw:
        raise ValueError("delay 必填，例如 '30m' 或 'in 2h'")
    m = _DELAY_RE.match(raw)
    if m:
        return float(m.group(1)) * _UNIT_SECONDS[m.group(2).lower()]
    if re.fullmatch(r"\d+(?:\.\d+)?", raw):
        return float(raw) * 60
    raise ValueError(f"无法解析 delay：{raw}（支持 30m / 1h / 2d / in 45m）")


def _dumps(obj: Any) -> str:
    return json.dumps(obj, ensure_ascii=False)


def _session_id(kw: dict[str, Any]) -> str:
    sid = str(kw.get("session_id") or "").strip()
    if sid:
        return sid
    from gateway.session_context import get_session_env
    return (get_session_env("HERMES_SESSION_ID", "") or "").strip()


def _handler(args: dict[str, Any], **kw: Any) -> str:
    from hermes_cli.followups import (
        capture_route, cancel_followup, create_followup, list_followups,
    )

    action = str(args.get("action") or "").strip()
    session_id = _session_id(kw)
    if not session_id:
        return tool_error("没有会话上下文（session_id 缺失），follow-up 无法绑定原会话", success=False)

    if action == "create":
        try:
            delay_s = parse_delay(str(args.get("delay") or ""))
            state = create_followup(
                session_id=session_id,
                prompt=str(args.get("prompt") or ""),
                delay_seconds=delay_s,
                route=capture_route(),
            )
        except ValueError as exc:
            return tool_error(str(exc), success=False)
        note = None
        from utils import env_var_enabled
        if not (env_var_enabled("HERMES_GATEWAY_SESSION") or env_var_enabled("HERMES_EXEC_ASK")):
            note = ("当前会话未标记网关上下文：follow-up 只在 gateway 进程运行时到期注入；"
                    "无网关时它不会触发。")
        return _dumps({
            "success": True,
            "action": "create",
            "id": state.id,
            "due_at": state.due_at,
            "delay_seconds": delay_s,
            "message": f"Follow-up {state.id} 已设定，将在 {int(delay_s)} 秒后唤醒本会话。",
            **({"note": note} if note else {}),
        })

    if action == "list":
        rows = list_followups(session_id)
        return _dumps({
            "success": True,
            "action": "list",
            "count": len(rows),
            "followups": [
                {"id": s.id, "status": s.status, "prompt": s.prompt, "due_at": s.due_at,
                 "attempts": s.attempts, "last_error": s.last_error}
                for s in rows
            ],
        })

    if action == "cancel":
        fid = str(args.get("id") or "").strip()
        if not fid:
            return tool_error("cancel 需要 id", success=False)
        ok = cancel_followup(fid, session_id=session_id)
        if not ok:
            return tool_error(f"取消失败：{fid} 不存在、不属于本会话或已是终态", success=False)
        return _dumps({"success": True, "action": "cancel", "id": fid})

    return tool_error("action 须为 create|list|cancel", success=False)


registry.register(
    name="followup_manage",
    toolset="followup",
    schema=FOLLOWUP_SCHEMA,
    handler=_handler,
    check_fn=lambda: True,
    emoji="⏳",
)
