"""Pure-function tests for the CompletionHandoff three-pillar normalizer.

Covers the alias mapping + empty-skeleton contract introduced with the
``swarm:cq16_handoff_normalize`` marker in ``hermes_cli/kanban_db.py``.
No database, no fixtures — only ``_normalize_handoff_metadata``.
"""

from hermes_cli.kanban_db import _HANDOFF_PILLARS, _normalize_handoff_metadata


def test_artifacts_alias_maps_to_artifacts_produced():
    result = _normalize_handoff_metadata({"artifacts": [{"path": "out/report.md"}]})
    assert result["artifacts_produced"] == [{"path": "out/report.md"}]
    assert "artifacts->artifacts_produced" in result["handoff_autofilled"]


def test_canonical_artifacts_produced_wins_over_alias():
    canonical = [{"path": "canonical.txt"}]
    result = _normalize_handoff_metadata(
        {"artifacts": [{"path": "alias.txt"}], "artifacts_produced": canonical}
    )
    assert result["artifacts_produced"] == canonical
    assert "artifacts->artifacts_produced" not in result["handoff_autofilled"]


def test_empty_artifacts_alias_is_not_mapped():
    result = _normalize_handoff_metadata({"artifacts": []})
    assert result["artifacts_produced"] == []
    assert "artifacts->artifacts_produced" not in result["handoff_autofilled"]
    assert "artifacts_produced=[]" in result["handoff_autofilled"]


def test_singular_decision_maps_to_decisions():
    result = _normalize_handoff_metadata({"decision": "ship the patch"})
    assert result["decisions"] == "ship the patch"
    assert "decision->decisions" in result["handoff_autofilled"]


def test_missing_pillars_filled_and_recorded():
    result = _normalize_handoff_metadata({"artifacts_produced": [{"path": "a"}]})
    assert result["findings"] == []
    assert result["decisions"] == []
    assert "findings=[]" in result["handoff_autofilled"]
    assert "decisions=[]" in result["handoff_autofilled"]


def test_native_full_handoff_untouched():
    metadata = {
        "artifacts_produced": [{"path": "a", "type": "report", "markings": []}],
        "findings": ["f1"],
        "decisions": ["d1"],
    }
    result = _normalize_handoff_metadata(dict(metadata))
    assert result == metadata
    assert "handoff_autofilled" not in result


def test_none_input_returns_three_empty_pillars():
    result = _normalize_handoff_metadata(None)
    assert result["artifacts_produced"] == []
    assert result["findings"] == []
    assert result["decisions"] == []
    assert set(result) == {
        "artifacts_produced",
        "findings",
        "decisions",
        "handoff_autofilled",
    }


def test_existing_autofilled_merged_without_duplicates():
    result = _normalize_handoff_metadata(
        {
            "artifacts": ["x"],
            "handoff_autofilled": ["artifacts->artifacts_produced", "legacy-entry"],
        }
    )
    filled = result["handoff_autofilled"]
    assert filled.count("artifacts->artifacts_produced") == 1
    assert "legacy-entry" in filled
    assert filled == [
        "artifacts->artifacts_produced",
        "legacy-entry",
        "findings=[]",
        "decisions=[]",
    ]


def test_input_dict_not_mutated():
    original = {"artifacts": ["x"]}
    _normalize_handoff_metadata(original)
    assert original == {"artifacts": ["x"]}
    assert "artifacts_produced" not in original
    assert "handoff_autofilled" not in original


def test_dict_shaped_findings_preserved():
    result = _normalize_handoff_metadata(
        {"artifacts_produced": [], "findings": {"summary": "ok"}, "decisions": []}
    )
    assert result["findings"] == {"summary": "ok"}
    assert isinstance(result["findings"], dict)
    assert "handoff_autofilled" not in result


def test_handoff_pillars_match_contract():
    assert isinstance(_HANDOFF_PILLARS, tuple)
    assert len(_HANDOFF_PILLARS) == 3
    assert _HANDOFF_PILLARS == ("artifacts_produced", "findings", "decisions")


def test_complete_task_wires_normalizer_into_run_metadata(tmp_path):
    """端到端走查（t_44ed058b AC-3）：别名键进 → closing run 上出现 canonical 三支柱。

    这条测试就是「一次真实 kanban_complete 走查」的可复跑版本：走
    ``hermes_cli.kanban_db.complete_task`` 真内核路径（工具/CLI/面板共用），
    用一次性临时库，不触碰任何共享板。
    """
    import json

    from hermes_cli import kanban_db as kdb
    from hermes_cli import kanban_db_connect as kbc

    conn = kbc.connect(tmp_path / "kanban.db")
    try:
        task_id = kdb.create_task(
            conn,
            title="CQ16 drill",
            assignee="drill-worker",
            workspace_kind="dir",
            workspace_path=str(tmp_path),
            initial_status="blocked",
        )
        ok = kdb.complete_task(
            conn,
            task_id,
            summary="drill completion",
            metadata={"artifacts": ["/tmp/drill.txt"], "decision": "ship it", "tests_run": 3},
        )
        assert ok is True
        row = conn.execute(
            "SELECT metadata FROM task_runs WHERE task_id = ? ORDER BY id DESC LIMIT 1",
            (task_id,),
        ).fetchone()
        md = json.loads(row[0])
        assert md["artifacts_produced"] == ["/tmp/drill.txt"]
        assert md["decisions"] == "ship it"
        assert md["findings"] == []
        # 原键保留：scratch 工件持久化（_persist_scratch_completion_artifacts）依赖它
        assert md["artifacts"] == ["/tmp/drill.txt"]
        assert "artifacts->artifacts_produced" in md["handoff_autofilled"]
        assert "findings=[]" in md["handoff_autofilled"]
    finally:
        conn.close()
