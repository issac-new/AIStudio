"""统一审批账本的 Hermes 写入面（P0b-2）。

只记录守卫终态，不改变审批结果，不保存命令/代码原文。所有业务异常均 fail-soft；
嵌套守卫只由最外层记账，避免终端守卫与通用审批门重复计数。
"""
from __future__ import annotations

import contextvars
import datetime
import functools
import json
import logging
import os
import uuid
from pathlib import Path
from typing import Any, Callable

logger = logging.getLogger(__name__)

_GUARD_DEPTH: contextvars.ContextVar[int] = contextvars.ContextVar("approval_ledger_guard_depth", default=0)

_RISK_BY_TOOL = {
    "read_file": "readonly",
    "write_file": "write_file",
    "edit_file": "write_file",
    "terminal": "shell",
    "execute_code": "shell",
    "approval_gate": "shell",
    "computer_use": "computer_use",
}


def _ledger_path() -> Path | None:
    explicit = os.environ.get("HERMES_APPROVAL_LEDGER_DIR", "").strip()
    if explicit:
        return Path(explicit) / "approval-ledger.jsonl"
    webui_home = os.environ.get("HERMES_WEB_UI_HOME", "").strip()
    if not webui_home:
        return None
    return Path(webui_home) / "approval-ledger" / "approval-ledger.jsonl"


def _entry_point(platform: str) -> str:
    if platform == "agent_bridge":
        return "hermes-agent-bridge"
    return f"hermes:{platform or 'cli'}"


def record_approval_decision(
    *, tool: str, result: dict[str, Any], session_id: str, profile: str,
    platform: str, mode: str,
) -> None:
    """把一次守卫终态写入 append-only JSONL；不落命令、代码、原因原文。"""
    try:
        # 终审 C4：terminal_approval_batch 的 prepare/consume 两跳共用同一决策 dict——
        # 首记后打标，第二跳（consume 命中）直接跳过，I4 计数不失真。
        if not isinstance(result, dict) or result.get("_ledger_recorded"):
            return
        path = _ledger_path()
        if path is None:
            return
        # 终审 C3：真实 pending 形状——action gate 是 status 值 "approval_required"；
        # command/code gate 是 status "pending_approval" ＋ approval_pending 键。
        status = result.get("status")
        pending = status in ("approval_required", "pending_approval") or bool(
            result.get("approval_pending") or result.get("approval_required"))
        approved = result.get("approved")
        if pending:
            record_type = "approval.pending"
            decided_by = "policy:risk-evaluated"
        elif approved is True and result.get("user_approved") is True:
            record_type = "approval.resolved"
            decided_by = "user"
        elif approved is True:
            record_type = "approval.exempted"
            decided_by = "policy:risk-evaluated" if mode == "guarded" else "policy:auto"
        elif approved is False:
            # 终审 I2：timeout/notify_failed/cancelled/blocked 也带 user_consent=False——
            # 仅 outcome=denied 才是真人拒绝，其余机器终态归策略。
            human_denied = result.get("user_consent") is False and result.get("outcome") == "denied"
            record_type = "approval.resolved"
            decided_by = "user" if human_denied else "policy:auto"
        else:
            return
        detail: dict[str, Any] = {}
        if result.get("outcome"):
            detail["outcome"] = str(result["outcome"])
        if result.get("pattern_key"):
            detail["patternKey"] = str(result["pattern_key"])
        # 批一 Task 11（spec 2026-11-19-ai-native-operating-model §4.3）：outcome-scoped
        # 守卫终态携带合同引用（allow 放行 / deny 拒绝 / pending 待决都可带），审批账与
        # 收件箱据此关联结果合同——outcomeId/contractVersion 透传进 detail。
        outcome_ref = result.get("outcome_ref")
        if isinstance(outcome_ref, dict):
            if outcome_ref.get("outcomeId"):
                detail["outcomeId"] = str(outcome_ref["outcomeId"])
            if outcome_ref.get("contractVersion") is not None:
                detail["contractVersion"] = outcome_ref["contractVersion"]
            # 审查 I1：owner/verifier 随终态入账（收件箱双签执法点名两角色）。
            if outcome_ref.get("ownerPersonId"):
                detail["ownerPersonId"] = str(outcome_ref["ownerPersonId"])
            if outcome_ref.get("verificationOwnerId"):
                detail["verificationOwnerId"] = str(outcome_ref["verificationOwnerId"])
        # 审查 M2（2026-11-20）：pending 记录带 dual_sign_required——T12 收件箱执法面靠
        # 此标记识别需双签的待决条目（gateway 面对该类条目 deny-only，放行只在收件箱）。
        if result.get("dual_sign_required"):
            detail["dualSignRequired"] = True
        record = {
            "recordType": record_type,
            "tool": str(tool),
            "riskClass": _RISK_BY_TOOL.get(str(tool), "shell"),
            "mode": mode if mode in {"build", "guarded", "plan", "yolo"} else "legacy",
            "policyId": f"four-mode-{mode}" if mode in {"build", "guarded", "plan", "yolo"} else "hermes-approval-legacy",
            "policyVersion": os.environ.get("HERMES_EXECUTION_CONTRACT_VERSION", "1.0.0"),
            "sessionId": str(session_id or ""),
            "profile": str(profile or ""),
            "entryPoint": _entry_point(platform),
            "decidedBy": decided_by,
            "ts": datetime.datetime.now(datetime.timezone.utc).isoformat(),
            "recordId": str(uuid.uuid4()),
        }
        if detail:
            record["detail"] = detail
        path.parent.mkdir(parents=True, exist_ok=True)
        with path.open("a", encoding="utf-8") as handle:
            handle.write(json.dumps(record, ensure_ascii=False) + "\n")
        try:
            result["_ledger_recorded"] = True
        except Exception:
            pass
    except Exception as exc:
        logger.warning("approval ledger write failed (tool=%s): %s", tool, type(exc).__name__)


def ledgered_guard(*, tool: str, mode: Callable[[], str]):
    """包装审批守卫：嵌套调用只记最外层，业务返回值原样返回。"""
    def decorate(fn):
        @functools.wraps(fn)
        def wrapped(*args, **kwargs):
            depth = _GUARD_DEPTH.get()
            token = _GUARD_DEPTH.set(depth + 1)
            try:
                result = fn(*args, **kwargs)
            finally:
                _GUARD_DEPTH.reset(token)
            if depth == 0 and isinstance(result, dict):
                # 终审 I1：全部取值（含 mode()）都在 try 内——账本侧任何异常不得
                # 顶掉守卫结果；此处再包一层，双保险于 record 内部的 fail-soft。
                try:
                    from approval import context as approval_context

                    profile = (os.environ.get("HERMES_PROFILE_NAME") or os.environ.get("HERMES_PROFILE") or "").strip()
                    if not profile:
                        profile = Path(os.environ.get("HERMES_HOME", "")).name
                    record_approval_decision(
                        tool=tool, result=result,
                        session_id=approval_context.get_current_session_key(default=""),
                        profile=profile,
                        platform=approval_context._get_session_platform(),
                        mode=mode(),
                    )
                except Exception as exc:
                    logger.warning("approval ledger guard hook failed (tool=%s): %s", tool, type(exc).__name__)
            return result
        return wrapped
    return decorate
