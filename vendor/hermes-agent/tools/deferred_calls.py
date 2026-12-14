"""延迟工具调用持久账本（Always-on Agents P6，2026-11-16）。

语义来源（Anthropic《Building always-on agents》权限·Deferred tool calls）：需要用户
确认的工具调用不再原地阻塞——结束本轮、把请求落盘、用户回复作为新事件唤醒会话继续。

契约：
- 记录落 ``<HERMES_HOME>/approvals/deferred.json``（JSON 数组，原子写，环形 200）；
- 用户答复走既有 studio-file-approval 协议：``responses/<request_id>.json``
  （``{request_id, choice: once|session|always|deny, by?}``）；
- 网关 watcher（``gateway/run_deferred.py``）轮询答复文件，settle 后向原会话注入
  「用户已答复」事件；
- 超时（缺省 24h）转 ``expired``，watcher 唤醒一次告知未批准。

工具结果的机器标记：``[deferred_tool_call:<id>]``——``agent/turn_tool_round.py`` 据此
结束本轮（结束 Run 而不是占用线程等用户）。
"""

from __future__ import annotations

import json
import logging
import os
import time
import uuid
from pathlib import Path
from typing import Any, Optional

logger = logging.getLogger(__name__)

DEFERRED_MARKER_PREFIX = "[deferred_tool_call:"
DEFAULT_TTL_SECONDS = 24 * 3600
MAX_RECORDS = 200
STATUSES = ("pending", "approved", "denied", "expired")


def deferred_root() -> Path:
    home = os.environ.get("HERMES_HOME") or os.path.expanduser("~/.hermes")
    return Path(home) / "approvals"


def deferred_file() -> Path:
    return deferred_root() / "deferred.json"


def responses_dir() -> Path:
    return deferred_root() / "responses"


def _read_all() -> list[dict[str, Any]]:
    path = deferred_file()
    if not path.exists():
        return []
    try:
        raw = json.loads(path.read_text(encoding="utf-8"))
    except Exception:
        logger.debug("deferred_calls: unreadable ledger", exc_info=True)
        return []
    return [r for r in raw if isinstance(r, dict) and isinstance(r.get("id"), str)] if isinstance(raw, list) else []


def _write_all(records: list[dict[str, Any]]) -> bool:
    path = deferred_file()
    try:
        path.parent.mkdir(parents=True, exist_ok=True)
        tmp = path.with_name(path.name + ".tmp")
        tmp.write_text(json.dumps(records, ensure_ascii=False, indent=2), encoding="utf-8")
        os.replace(tmp, path)
        return True
    except Exception:
        logger.warning("deferred_calls: ledger write failed", exc_info=True)
        return False


def record_deferred(
    *,
    session_key: str,
    session_id: str = "",
    request_id: str = "",
    tool: str = "",
    preview: str = "",
    risk: str = "",
    route: Optional[dict[str, str]] = None,
    outcome_ref: Optional[dict[str, Any]] = None,
    dual_sign_required: bool = False,
    ttl_seconds: float = DEFAULT_TTL_SECONDS,
    now: Optional[float] = None,
) -> dict[str, Any]:
    """落一条 pending 延迟调用；返回记录（含 id）。

    *outcome_ref*/*dual_sign_required*（批一 Task 11 审查复审 M1）：outcome-scoped
    守卫的超时挂起携带合同引用与双签标记，T12 审批收件箱靠它们识别需双签的待决条目。"""
    at = now if now is not None else time.time()
    rid = request_id or uuid.uuid4().hex
    record = {
        "id": uuid.uuid4().hex[:12],
        "session_key": session_key,
        "session_id": session_id,
        "request_id": rid,
        "tool": tool,
        "preview": (preview or "")[:500],
        "risk": risk,
        "route": dict(route or {}),
        "created_at": at,
        "expires_at": at + max(60.0, float(ttl_seconds)),
        "status": "pending",
    }
    if isinstance(outcome_ref, dict) and outcome_ref:
        record["outcome_ref"] = dict(outcome_ref)
    if dual_sign_required:
        record["dual_sign_required"] = True
    records = _read_all()
    records.append(record)
    if len(records) > MAX_RECORDS:
        records = records[-MAX_RECORDS:]
    _write_all(records)
    logger.info("deferred_calls: recorded %s (session=%s tool=%s)", record["id"], session_key, tool)
    return record


def list_deferred(status: Optional[str] = None) -> list[dict[str, Any]]:
    records = _read_all()
    if status is None:
        return records
    return [r for r in records if r.get("status") == status]


def settle_deferred(deferred_id: str, decision: str, *, now: Optional[float] = None, by: str = "") -> Optional[dict[str, Any]]:
    """裁决一条 pending 记录；非 pending 返回 None（幂等：先到先得）。"""
    choice = (decision or "").strip().lower()
    if choice not in ("once", "session", "always", "deny"):
        return None
    at = now if now is not None else time.time()
    records = _read_all()
    for r in records:
        if r.get("id") != deferred_id:
            continue
        if r.get("status") != "pending":
            return None
        r["status"] = "denied" if choice == "deny" else "approved"
        r["decision"] = choice
        r["decided_at"] = at
        if by:
            r["decided_by"] = by
        _write_all(records)
        return r
    return None


def expire_deferred(*, now: Optional[float] = None) -> list[dict[str, Any]]:
    """把过期 pending 标 expired；返回本次过期的记录（供 watcher 唤醒告知）。"""
    at = now if now is not None else time.time()
    records = _read_all()
    expired: list[dict[str, Any]] = []
    for r in records:
        if r.get("status") == "pending" and float(r.get("expires_at") or 0) <= at:
            r["status"] = "expired"
            r["decided_at"] = at
            expired.append(r)
    if expired:
        _write_all(records)
    return expired


def read_response(request_id: str) -> Optional[dict[str, Any]]:
    """读 studio-file-approval 响应文件；不存在/非法返回 None。"""
    if not request_id:
        return None
    path = responses_dir() / f"{request_id}.json"
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
    except Exception:
        return None
    if not isinstance(data, dict) or data.get("request_id") != request_id:
        return None
    return data


def deferred_marker(deferred_id: str) -> str:
    return f"{DEFERRED_MARKER_PREFIX}{deferred_id}]"
