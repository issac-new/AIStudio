"""Parked replies: a platform that refuses every bot-initiated send until the PEER messages the bot again (the WeChat
iLink adapter's ``session not ready``) must not cost a reply its retry budget, and the peer's next message must carry
the parked answers out.

Contract (gateway/delivery_ledger.py, the SQLite obligation verbs and GatewayStartupMixin):
- a peer-wait failure has no deadline: no timer lane and no reconnect sweep touches it
- the restart sweep ADOPTS it without spending an attempt, whatever was spent before and whether or not the platform is
  deliverable on that boot; only the day-old cutoff abandons it
- the peer's fresh inbound claims exactly that peer's parked rows for that bot and sends them with the peer-wait
  marker; the owner hears of it
- the trigger is host-side at ``_handle_message`` entry (GatewayInboundMixin), so it survives a platform plugin update;
  only an inbound that carries iLink's ``context_token`` wakes a peer
- refused again after the inbound, the row returns to parked with that attempt refunded; any other refusal keeps the
  ordinary failure path
- the owner is told once per peer when a reply parks, and again when the parked replies go out
"""

import asyncio
import logging
import os
import time
from unittest.mock import AsyncMock, MagicMock

import pytest

from gateway import delivery_ledger as dl
from gateway.config import Platform
from gateway.platforms.event import MessageEvent, MessageType
from gateway.session import SessionSource
from persistence.authority.coordination import OBLIGATION_PEER_WAIT_MARKER
from persistence_assembly import profile_scope
from tests.fixtures.storage_holder import raw_holder
from tests.gateway.fixtures.storage_handles import close_storage_handles, storage_handle

# The ledger is platform-agnostic; WeChat is a plugin platform core tests cannot name, so the rows ride telegram.
PLATFORM = "telegram"
PEER = "peer-1@im.wechat"
OTHER_PEER = "peer-2@im.wechat"
PROFILE = "k12edu-orchestrator"
PEER_WAIT = ("iLink sendmessage session not ready: ret=-2 errcode=None errmsg=prepare failed"
             " — the user must send the bot a message first (or re-pair)")
A_DAY = 24 * 3600


@pytest.fixture(autouse=True)
def _fresh_db(tmp_path, monkeypatch):
    """Isolated state.db per test: the ledger opens the launch home's store."""
    home = tmp_path / ".hermes"
    home.mkdir()
    monkeypatch.setattr(dl, "_scope", lambda: profile_scope(home=home))
    yield


def _record(oid, chat_id=PEER, *, profile=PROFILE):
    dl.record_obligation(
        obligation_id=oid,
        session_key=f"agent:main:{PLATFORM}:dm:{chat_id}:{oid}",
        platform=PLATFORM,
        chat_id=chat_id,
        thread_id=None,
        content=f"answer {oid}",
        adapter_profile=profile,
    )


def _holder():
    """The holder of the ledger's store, for rows the tests read or force by hand."""
    return raw_holder(storage_handle(dl._scope().profile_dir))


def _execute(sql, params=()):
    _holder()._execute_write(lambda conn: conn.execute(sql, params))


def _row(oid):
    with _holder()._read_ctx() as conn:
        r = conn.execute(
            """SELECT state, attempts, last_error, owner_pid
               FROM delivery_obligations WHERE obligation_id=?""",
            (oid,),
        ).fetchone()
    return None if r is None else {"state": r[0], "attempts": r[1], "last_error": r[2], "owner_pid": r[3]}


def _parked(oid, chat_id=PEER, *, profile=PROFILE, spent=0):
    """A reply the current process parked after ``spent`` ordinary failures."""
    _record(oid, chat_id, profile=profile)
    dl.mark_failed(oid, PEER_WAIT)
    if spent:
        _execute("UPDATE delivery_obligations SET attempts=? WHERE obligation_id=?", (spent, oid))


def _orphan(oid):
    """Make the row look like it belongs to a dead process."""
    _execute("UPDATE delivery_obligations SET owner_pid=999999999, owner_started_at=1 WHERE obligation_id=?", (oid,))


def _age(oid, seconds):
    _execute("UPDATE delivery_obligations SET created_at=? WHERE obligation_id=?", (time.time() - seconds, oid))


def _runner(adapter, profile=PROFILE):
    """A bare GatewayRunner whose only WeChat bot is ``profile``'s."""
    from gateway.run import GatewayRunner

    runner = object.__new__(GatewayRunner)
    runner.adapters = {}
    runner._profile_adapters = {profile: {Platform.TELEGRAM: adapter}}
    runner._active_profile_name = lambda: "default"
    store = MagicMock()
    store.clear_resume_pending = AsyncMock()
    store._store = None
    runner.session_store = None
    runner._async_session_store = store
    runner._notify_owner = AsyncMock(return_value=True)
    return runner


def _adapter(outcome):
    """A bot whose every send succeeds (``outcome`` True) or fails with ``outcome`` as the error."""
    adapter = MagicMock()
    adapter.send = AsyncMock(return_value=MagicMock(
        success=outcome is True, error="" if outcome is True else outcome))
    return adapter


class TestPeerWaitPolicy:
    def test_the_refusal_is_recognized_and_has_no_deadline(self):
        assert dl.is_peer_wait_error(PEER_WAIT)
        rate_limited = "iLink sendmessage rate limited: ret=-2 errcode=None errmsg=rate limited"
        assert not dl.is_peer_wait_error(rate_limited) and not dl.is_peer_wait_error("send_path_degraded")
        assert dl.retry_not_before(100.0, PEER_WAIT, 0) is None
        assert dl.retry_not_before(100.0, "boom", 0) == 130.0

    def test_no_timer_lane_touches_a_parked_row(self):
        _parked("ob-1")
        assert dl.pending_retries() == []
        assert dl.sweep_failed_for_runtime(PLATFORM, profile=PROFILE) == []
        assert _row("ob-1")["state"] == "failed"

    def test_restart_sweep_adopts_without_spending_an_attempt(self):
        _parked("ob-1", spent=3)  # its whole budget is spent on an ordinary lane: still not abandoned
        _orphan("ob-1")
        (adopted,) = dl.sweep_recoverable(
            deliverable_platforms={"slack"}, deliverable_targets={("slack", "default")})
        assert (adopted["obligation_id"], adopted["adopted"], adopted["attempts"], adopted.get("marker"),
                adopted.get("not_before"), adopted.get("peer_wait")) == ("ob-1", True, 3, None, None, None)
        assert _row("ob-1") == {"state": "failed", "attempts": 3, "last_error": PEER_WAIT, "owner_pid": os.getpid()}
        assert dl.pending_retries() == []

    def test_restart_sweep_abandons_a_parked_row_past_a_day(self):
        _parked("ob-1")
        _orphan("ob-1")
        _age("ob-1", A_DAY + 60)
        assert dl.sweep_recoverable(deliverable_platforms={"slack"}, deliverable_targets={("slack", "default")}) == []
        assert _row("ob-1")["state"] == "abandoned"


class TestPeerWakeSweep:
    def test_claims_only_that_peers_parked_rows_for_that_bot(self):
        _parked("ob-1")
        _parked("ob-2", spent=3)
        _parked("ob-other-peer", OTHER_PEER)
        _parked("ob-other-bot", profile="default")
        _parked("ob-dead")
        _orphan("ob-dead")
        _record("ob-boom")
        dl.mark_failed("ob-boom", "boom")

        claimed = dl.sweep_peer_waiting(PLATFORM, PEER, profile=PROFILE)

        assert sorted(c["obligation_id"] for c in claimed) == ["ob-1", "ob-2"]
        assert sorted(c["attempts"] for c in claimed) == [1, 4]
        for c in claimed:
            assert (c["peer_wait"], c["marker"], c["last_error"], c["needs_marker"], c["profile"]) == (
                True, OBLIGATION_PEER_WAIT_MARKER, PEER_WAIT, True, PROFILE)
        assert [_row(oid)["state"] for oid in ("ob-1", "ob-2")] == ["attempting", "attempting"]
        for oid in ("ob-other-peer", "ob-other-bot", "ob-boom", "ob-dead"):
            assert _row(oid)["state"] == "failed"
        assert _row("ob-dead")["owner_pid"] == 999999999
        assert dl.sweep_peer_waiting(PLATFORM, PEER, profile=PROFILE) == []

    def test_a_parked_row_past_a_day_is_abandoned_by_the_wake(self):
        _parked("ob-old")
        _age("ob-old", A_DAY + 60)
        assert dl.sweep_peer_waiting(PLATFORM, PEER, profile=PROFILE) == []
        assert _row("ob-old")["state"] == "abandoned"


class TestPeerWakeRedelivery:
    @pytest.mark.asyncio
    async def test_the_peers_inbound_sends_its_parked_replies_with_the_marker_and_tells_the_owner(self):
        _parked("ob-1")
        _parked("ob-2")
        adapter = _adapter(True)
        runner = _runner(adapter)

        assert await runner._redeliver_peer_waiting_obligations(Platform.TELEGRAM, PEER, profile=PROFILE) == 2

        sent = [call.kwargs for call in adapter.send.await_args_list]
        assert [s["chat_id"] for s in sent] == [PEER, PEER]
        assert all(s["content"].startswith(OBLIGATION_PEER_WAIT_MARKER) for s in sent)
        assert {s["content"].removeprefix(OBLIGATION_PEER_WAIT_MARKER) for s in sent} == {"answer ob-1", "answer ob-2"}
        # The answer is in the ledger: its turn must not resume as well.
        assert runner._async_session_store.clear_resume_pending.await_count == 2
        assert [_row(oid)["state"] for oid in ("ob-1", "ob-2")] == ["delivered", "delivered"]
        (notice, *rest) = runner._notify_owner.await_args_list
        assert rest == []
        assert (notice.args[0], notice.args[1]) == (
            "✓ 已向微信联系人 peer-1 补发 2 条此前没有送达的回复。", "reply-redelivered")

    @pytest.mark.asyncio
    async def test_refused_again_the_row_returns_to_parked_with_its_attempt_refunded(self):
        _parked("ob-1", spent=2)
        runner = _runner(_adapter(PEER_WAIT))

        assert await runner._redeliver_peer_waiting_obligations(Platform.TELEGRAM, PEER, profile=PROFILE) == 0

        assert _row("ob-1") == {"state": "failed", "attempts": 2, "last_error": PEER_WAIT, "owner_pid": os.getpid()}
        assert dl.pending_retries() == []  # still parked: the next inbound claims it again, no timer does
        runner._notify_owner.assert_not_awaited()

    @pytest.mark.asyncio
    async def test_another_refusal_keeps_the_ordinary_failure_path(self):
        _parked("ob-1")
        runner = _runner(_adapter("iLink sendmessage error: ret=500 errcode=None errmsg=unknown error"))

        assert await runner._redeliver_peer_waiting_obligations(Platform.TELEGRAM, PEER, profile=PROFILE) == 0

        assert _row("ob-1") == {"state": "failed", "attempts": 1,
                                "last_error": "iLink sendmessage error: ret=500 errcode=None errmsg=unknown error",
                                "owner_pid": os.getpid()}

    @pytest.mark.asyncio
    async def test_a_claim_whose_session_flag_cannot_be_cleared_is_released_back_to_parked(self):
        _parked("ob-1")
        adapter = _adapter(True)
        runner = _runner(adapter)
        runner._async_session_store.clear_resume_pending = AsyncMock(side_effect=RuntimeError("store down"))

        assert await runner._redeliver_peer_waiting_obligations(Platform.TELEGRAM, PEER, profile=PROFILE) == 0

        adapter.send.assert_not_awaited()
        assert _row("ob-1") == {"state": "failed", "attempts": 0, "last_error": PEER_WAIT, "owner_pid": os.getpid()}

    @pytest.mark.asyncio
    async def test_nothing_parked_is_a_no_op(self):
        adapter = _adapter(True)
        runner = _runner(adapter)

        assert await runner._redeliver_peer_waiting_obligations(Platform.TELEGRAM, PEER, profile=PROFILE) == 0

        adapter.send.assert_not_awaited()
        runner._async_session_store.clear_resume_pending.assert_not_awaited()
        runner._notify_owner.assert_not_awaited()


class TestOwnerNotices:
    @pytest.mark.asyncio
    async def test_a_park_is_announced_once_per_peer_until_its_replies_go_out(self):
        _parked("ob-1")
        runner = _runner(_adapter(True))

        await runner._notify_owner_reply_parked(Platform.TELEGRAM, PEER, profile=PROFILE)
        await runner._notify_owner_reply_parked(Platform.TELEGRAM, PEER, profile=PROFILE)  # a second parked reply
        assert runner._notify_owner.await_count == 1
        (first, *rest) = runner._notify_owner.await_args_list
        assert rest == [] and first.args[1] == "reply-parked"
        assert "peer-1" in first.args[0] and "补发" in first.args[0]

        assert await runner._redeliver_peer_waiting_obligations(Platform.TELEGRAM, PEER, profile=PROFILE) == 1
        assert [call.args[1] for call in runner._notify_owner.await_args_list] == ["reply-parked", "reply-redelivered"]

        await runner._notify_owner_reply_parked(Platform.TELEGRAM, PEER, profile=PROFILE)  # news again
        assert [call.args[1] for call in runner._notify_owner.await_args_list] == [
            "reply-parked", "reply-redelivered", "reply-parked"]

    @pytest.mark.asyncio
    async def test_a_notice_no_home_channel_takes_still_reaches_the_error_log(self, caplog):
        from gateway.run import GatewayRunner

        runner = object.__new__(GatewayRunner)  # no config, no home channel

        with caplog.at_level(logging.WARNING, logger="gateway.run"):
            assert await runner._notify_owner("⚠ notice", "reply-parked") is False

        assert [r.getMessage() for r in caplog.records if r.levelno == logging.WARNING] == [
            "owner notice undeliverable (reply-parked): ⚠ notice"]

    @pytest.mark.asyncio
    async def test_a_notice_goes_out_through_every_served_home_channel(self):
        runner = _runner(_adapter(True))
        del runner._notify_owner  # the real notice, with the home channels faked below
        first = MagicMock(chat_id="!first:matrix.test")
        second = MagicMock(chat_id="!second:matrix.test")
        channels = [(None, Platform.MATRIX, None, first, MagicMock()), ("k12", Platform.TELEGRAM, None, second, MagicMock())]
        runner._served_home_channel_transports = lambda: iter(channels)
        outcomes = iter([False, True])
        runner._send_home_channel_message = AsyncMock(side_effect=lambda *a, **k: next(outcomes))

        assert await runner._notify_owner("⚠ notice", "reply-parked") is True

        assert [call.args[1] for call in runner._send_home_channel_message.await_args_list] == [first, second]
        assert all(call.args[3] == "⚠ notice" for call in runner._send_home_channel_message.await_args_list)


class TestInboundWake:
    """``_handle_message`` entry: an inbound carrying iLink's ``context_token`` wakes that peer's parked replies
    before admission; nothing else does, and a failing wake never holds back intake."""

    @staticmethod
    def _event(raw, *, profile=PROFILE):
        source = SessionSource(platform=Platform.TELEGRAM, chat_id=PEER, chat_type="dm")
        source.profile = profile
        return MessageEvent(text="hi", message_type=MessageType.TEXT, source=source, message_id="m-1",
                            raw_message=raw)

    @staticmethod
    def _runner(order, *, wake_error=None):
        from gateway.run import GatewayRunner

        async def _wake(*args, **kwargs):
            order.append("wake")
            if wake_error is not None:
                raise wake_error

        async def _admit(_event):
            order.append("admit")
            return None

        runner = object.__new__(GatewayRunner)
        runner._redeliver_peer_waiting_obligations = AsyncMock(side_effect=_wake)
        runner._hm_admit_event = AsyncMock(side_effect=_admit)
        return runner

    @pytest.mark.asyncio
    async def test_an_inbound_carrying_the_token_wakes_that_peers_parked_replies_before_admission(self):
        order = []
        runner = self._runner(order)

        assert await runner._handle_message(self._event({"context_token": "tok-1"})) is None

        assert order == ["wake", "admit"]
        runner._redeliver_peer_waiting_obligations.assert_awaited_once_with(
            Platform.TELEGRAM, PEER, profile=PROFILE)

    @pytest.mark.asyncio
    async def test_the_primary_bot_wakes_with_no_profile(self):
        order = []
        runner = self._runner(order)

        await runner._handle_message(self._event({"context_token": "tok-1"}, profile=None))

        runner._redeliver_peer_waiting_obligations.assert_awaited_once_with(Platform.TELEGRAM, PEER, profile=None)

    @pytest.mark.asyncio
    @pytest.mark.parametrize("raw", [None, "not a dict", {}, {"context_token": ""}, {"context_token": "   "}])
    async def test_an_inbound_without_a_fresh_token_wakes_nothing(self, raw):
        order = []
        runner = self._runner(order)

        await runner._handle_message(self._event(raw))

        runner._redeliver_peer_waiting_obligations.assert_not_awaited()
        assert order == ["admit"]

    @pytest.mark.asyncio
    async def test_an_event_without_a_source_wakes_nothing(self):
        order = []
        runner = self._runner(order)

        await runner._handle_message(MessageEvent(text="hi", message_type=MessageType.TEXT, message_id="m-1",
                                                  raw_message={"context_token": "tok-1"}))

        runner._redeliver_peer_waiting_obligations.assert_not_awaited()
        assert order == ["admit"]

    @pytest.mark.asyncio
    async def test_a_failing_wake_never_holds_back_intake(self):
        order = []
        runner = self._runner(order, wake_error=RuntimeError("ledger down"))

        assert await runner._handle_message(self._event({"context_token": "tok-1"})) is None

        assert order == ["wake", "admit"]


class TestProducerParks:
    @pytest.mark.asyncio
    async def test_a_peer_wait_failure_tells_the_owner_and_arms_no_timer(self):
        from gateway.platforms.base_delivery_ledger import finalize_final_obligation

        _record("ob-1")
        dl.mark_attempting("ob-1")
        adapter = MagicMock()
        adapter.gateway_runner = MagicMock()
        adapter.gateway_runner._notify_owner_reply_parked = AsyncMock()
        delivery_adapter = MagicMock()
        delivery_adapter._owner_profile = PROFILE
        event = MessageEvent(
            text="hi", message_type=MessageType.TEXT,
            source=SessionSource(platform=Platform.TELEGRAM, chat_id=PEER, chat_type="dm"), message_id="m-1")

        await finalize_final_obligation(adapter, "ob-1", MagicMock(success=False, error=PEER_WAIT), event, delivery_adapter)
        await asyncio.sleep(0)  # the notice is scheduled, not awaited, by the send path

        adapter.gateway_runner._notify_owner_reply_parked.assert_awaited_once_with(
            Platform.TELEGRAM, PEER, profile=PROFILE)
        adapter.gateway_runner._schedule_flood_redelivery.assert_not_called()
        assert _row("ob-1") == {"state": "failed", "attempts": 0, "last_error": PEER_WAIT, "owner_pid": os.getpid()}
