"""HumanGate waits are visible, but are not dispatcher stalls."""

from gateway import kanban_watchers_dispatcher as health


def setup_function():
    health._HEALTH.update(last_spawn_ts=0.0, stall_ticks=0, last_tick_ts=0.0, total_ticks=0)


def test_waiting_for_human_decision_is_not_a_stall():
    health._HEALTH["stall_ticks"] = 17
    health._record_tick(False, waiting_decisions=5)

    assert health._HEALTH["stall_ticks"] == 0
    assert health._HEALTH["waiting_decisions"] == 5
    assert health._HEALTH["last_spawn_ts"] == 0.0


def test_zero_spawn_without_decision_wait_still_counts_as_stall():
    health._record_tick(False, waiting_decisions=0)

    assert health._HEALTH["stall_ticks"] == 1
    assert health._HEALTH["waiting_decisions"] == 0


def test_real_spawn_resets_stall_and_clears_decision_wait():
    health._HEALTH.update(stall_ticks=9, waiting_decisions=4)
    health._record_tick(True, waiting_decisions=0)

    assert health._HEALTH["stall_ticks"] == 0
    assert health._HEALTH["waiting_decisions"] == 0
    assert health._HEALTH["last_spawn_ts"] > 0
