"""L064 S4/D6：kanban_gates 验收假通过收紧与 validator 契约测试。

- requiredHumanApproval：词边界匹配 APPROVED，排除 NOT APPROVED / NOT_APPROVED /
  DISAPPROVED / APPROVED_BY_BOT / 中文「不/未」紧邻否定。
- validatorCommand：保持「证据字面量门」既有契约（只校验证据含命令字符串），
  失败 detail 明示其不证明执行通过。
- validatorExec：现有 test_kanban_gates.py::test_unavailable_validator_fails_open
  锁死默认 fail-open 契约（工具缺席不拦卡、detail 含 fail-open），按规格 D6 不改默认，
  增加显式环境开关 KANBAN_GATE_VALIDATOR_FAIL_OPEN=0 或 KANBAN_GATE_VALIDATOR_STRICT=1
  收紧 blocking 路径（工具不可用时 ok=False，reason 复用冻结词表 validator_failed）。
所有 validatorExec 测试均 monkeypatch urllib.request.urlopen，绝不发真实网络请求。
"""

from __future__ import annotations

import io
import json
import urllib.request

import pytest

from hermes_cli import kanban_db as kb
from hermes_cli import kanban_db_connect as kbc
from hermes_cli.kanban_gates import (
    APPROVAL_MARKER,
    GATE_REASONS,
    GateBlockedError,
    _run_ontology_validator,
    enforce_column_gates,
    evaluate_gates,
    gate_transition,
)


def _approval_ok(title: str, body: str) -> bool:
    results = evaluate_gates(
        title=title, body=body, evidence=None, gates={"requiredHumanApproval": True}
    )
    assert len(results) == 1 and results[0]["gate"] == "requiredHumanApproval"
    return results[0]["ok"]


class TestHumanApprovalNegation:
    def test_constant_preserved(self):
        assert APPROVAL_MARKER == "APPROVED"

    @pytest.mark.parametrize("text", [
        "APPROVED",
        "reviewer verdict: APPROVED.",
        "approved by lead",  # 非否定小写批准同样成立
        "NOT APPROVED earlier, later APPROVED by human",  # 存在任一非否定批准
        "(APPROVED)",
    ])
    def test_positive_verdicts_pass(self, text):
        assert _approval_ok("card", text) is True

    @pytest.mark.parametrize("text", [
        "NOT APPROVED",
        "not APPROVED",
        "NOT  APPROVED",
        "NOT\nAPPROVED",
        "NOT_APPROVED",
        "not_approved",
        "未APPROVED",
        "未 APPROVED",
        "不APPROVED",
        "不 APPROVED",
        "DISAPPROVED",
        "UNAPPROVED",
        "APPROVED_BY_BOT",
        "UNAPPROVED!",
        "pending review, no verdict yet",
    ])
    def test_negated_or_embedded_approved_rejected(self, text):
        assert _approval_ok("card", text) is False

    def test_negated_title_not_rescued_but_body_can_approve(self):
        results = evaluate_gates(
            title="NOT APPROVED", body="后续人工复核：APPROVED", evidence=None,
            gates={"requiredHumanApproval": True},
        )
        assert results[0]["ok"] is True
        # 仅否定结论时 ok=False 且沿用冻结 reason 与可读 detail
        failed = evaluate_gates(
            title="task", body="NOT APPROVED", evidence=None,
            gates={"requiredHumanApproval": True},
        )
        assert failed[0]["ok"] is False
        assert failed[0]["reason"] == "approval_required"
        assert "approval_required" in GATE_REASONS
        assert "APPROVED" in failed[0]["detail"]

    def test_complete_task_blocking_rejects_not_approved(self, fresh_home):
        _write_gates(fresh_home, {"done": {"requiredHumanApproval": True, "gateMode": "blocking"}})
        conn = _connect()
        tid = kb.create_task(conn, title="card", body="NOT APPROVED", assignee="sage", priority=1)
        with pytest.raises(GateBlockedError):
            kb.complete_task(conn, tid, result="done work", summary="done work")
        assert kb.get_task(conn, tid).status == "ready"


class TestValidatorCommandLiteralContract:
    def test_literal_presence_still_satisfies_gate(self):
        # 契约保持：validatorCommand 是证据字面量门，evidence 含命令字符串即 true
        results = evaluate_gates(
            title="t", body="b", evidence="command: pytest -q output follows (0 passed, 5 failed)",
            gates={"validatorCommand": "pytest -q"},
        )
        assert results == [{"gate": "validatorCommand", "ok": True}]

    def test_missing_literal_fails_with_boundary_hint(self):
        results = evaluate_gates(
            title="t", body="b", evidence="all green",
            gates={"validatorCommand": "pytest -q"},
        )
        assert results[0]["ok"] is False
        assert results[0]["reason"] == "validator_failed"
        assert "pytest -q" in results[0]["detail"]
        # 提示本门只查字面量、不证明执行通过
        assert "literal" in results[0]["detail"].lower()


class _FakeConn:
    """_run_ontology_validator 只需 _board_slug_for_validator 容错推 slug。"""

    def execute(self, *_args, **_kwargs):
        raise RuntimeError("no db in unit stub")


def _raise_oserror(*_args, **_kwargs):
    raise OSError("simulated connection refused")


def _raise_timeout(*_args, **_kwargs):
    raise TimeoutError("simulated read timeout")


class _FakeResp:
    def __init__(self, payload: dict):
        self._raw = json.dumps(payload).encode("utf-8")

    def __enter__(self):
        return io.BytesIO(self._raw)

    def __exit__(self, *_exc):
        return False


class TestValidatorExecAvailability:
    @pytest.fixture(autouse=True)
    def _clean_env_and_no_network(self, monkeypatch):
        monkeypatch.delenv("KANBAN_GATE_VALIDATOR_FAIL_OPEN", raising=False)
        monkeypatch.delenv("KANBAN_GATE_VALIDATOR_STRICT", raising=False)
        monkeypatch.setenv("HERMES_STUDIO_ONTOLOGY_URL", "http://127.0.0.1:9")
        # 默认禁网：除显式 stub 测试外，urlopen 一律模拟连接失败
        monkeypatch.setattr(urllib.request, "urlopen", _raise_oserror)

    def test_default_fail_open_contract_kept(self):
        r = _run_ontology_validator(_FakeConn(), "t1")
        assert r["gate"] == "validatorExec" and r["ok"] is True
        assert "fail-open" in r["detail"]

    def test_explicit_fail_open_env(self, monkeypatch):
        monkeypatch.setenv("KANBAN_GATE_VALIDATOR_FAIL_OPEN", "1")
        r = _run_ontology_validator(_FakeConn(), "t1")
        assert r["ok"] is True and "fail-open" in r["detail"]

    @pytest.mark.parametrize("env_key,env_val", [
        ("KANBAN_GATE_VALIDATOR_FAIL_OPEN", "0"),
        ("KANBAN_GATE_VALIDATOR_FAIL_OPEN", "false"),
        ("KANBAN_GATE_VALIDATOR_FAIL_OPEN", "OFF"),
        ("KANBAN_GATE_VALIDATOR_STRICT", "1"),
        ("KANBAN_GATE_VALIDATOR_STRICT", "true"),
    ])
    def test_strict_switch_fails_closed_on_unavailable(self, monkeypatch, env_key, env_val):
        monkeypatch.setenv(env_key, env_val)
        r = _run_ontology_validator(_FakeConn(), "t1")
        assert r["gate"] == "validatorExec" and r["ok"] is False
        assert r["reason"] == "validator_failed"
        assert r["reason"] in GATE_REASONS
        assert "validator_unavailable" in r["detail"]
        assert "fail-closed" in r["detail"]

    def test_strict_switch_fails_closed_on_timeout(self, monkeypatch):
        monkeypatch.setenv("KANBAN_GATE_VALIDATOR_FAIL_OPEN", "0")
        monkeypatch.setattr(urllib.request, "urlopen", _raise_timeout)
        r = _run_ontology_validator(_FakeConn(), "t1")
        assert r["ok"] is False and r["reason"] == "validator_failed"

    def test_strict_switch_blocks_real_transition(self, monkeypatch, fresh_home):
        monkeypatch.setenv("KANBAN_GATE_VALIDATOR_FAIL_OPEN", "0")
        _write_gates(fresh_home, {"done": {"validatorExec": True, "gateMode": "blocking"}})
        conn = _connect()
        tid = kb.create_task(conn, title="card", body="work", assignee="sage", priority=1)
        with pytest.raises(GateBlockedError):
            kb.complete_task(conn, tid, result="ok", summary="ok")
        assert kb.get_task(conn, tid).status == "ready"

    def test_strict_switch_blocks_enforce_and_gate_transition(self, monkeypatch, fresh_home):
        monkeypatch.setenv("KANBAN_GATE_VALIDATOR_STRICT", "1")
        _write_gates(fresh_home, {"done": {"validatorExec": True, "gateMode": "blocking"}})
        conn = _connect()
        tid = kb.create_task(conn, title="card", body="work", assignee="sage", priority=1)
        with pytest.raises(GateBlockedError):
            enforce_column_gates(conn, tid, "done", record=False)
        with pytest.raises(GateBlockedError):
            gate_transition(conn, tid, "done", evidence="ok", dry_run=True)

    def test_strict_switch_warning_mode_audits_without_blocking(self, monkeypatch, fresh_home):
        monkeypatch.setenv("KANBAN_GATE_VALIDATOR_FAIL_OPEN", "0")
        _write_gates(fresh_home, {"done": {"validatorExec": True, "gateMode": "warning"}})
        conn = _connect()
        tid = kb.create_task(conn, title="card", body="work", assignee="sage", priority=1)
        results = enforce_column_gates(conn, tid, "done")
        assert results[0]["ok"] is False
        rows = conn.execute(
            "SELECT kind FROM task_events WHERE task_id = ? AND kind = 'gate_warning'", (tid,)
        ).fetchall()
        assert len(rows) == 1

    def test_default_fail_open_allows_transition_end_to_end(self, fresh_home):
        _write_gates(fresh_home, {"done": {"validatorExec": True, "gateMode": "blocking"}})
        conn = _connect()
        tid = kb.create_task(conn, title="card", body="work", assignee="sage", priority=1)
        assert kb.complete_task(conn, tid, result="ok", summary="ok") is not False
        assert kb.get_task(conn, tid).status == "done"

    def test_real_validator_violation_still_blocks_regardless_of_switch(self, monkeypatch, fresh_home):
        monkeypatch.setenv("KANBAN_GATE_VALIDATOR_FAIL_OPEN", "1")
        monkeypatch.setattr(
            urllib.request, "urlopen",
            lambda *_a, **_k: _FakeResp({"ok": False, "violations": [{"code": "c", "path": "p", "detail": "bad"}]}),
        )
        r = _run_ontology_validator(_FakeConn(), "t1")
        assert r["ok"] is False and r["reason"] == "validator_failed"


def _connect():
    return kbc.connect()


def _write_gates(home, gates):
    (home / "gates.json").write_text(json.dumps(gates), encoding="utf-8")


@pytest.fixture()
def fresh_home(tmp_path, monkeypatch):
    home = tmp_path / "hermes-home"
    home.mkdir()
    monkeypatch.setenv("HERMES_HOME", str(home))
    monkeypatch.setenv("HERMES_KANBAN_HOME", str(home))
    try:
        import hermes_constants
        hermes_constants._cached_default_hermes_root = None  # type: ignore[attr-defined]
    except Exception:
        pass
    kb._INITIALIZED_PATHS.clear()
    yield home
    kb._INITIALIZED_PATHS.clear()
