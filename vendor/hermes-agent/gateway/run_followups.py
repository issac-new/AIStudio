"""Follow-up watcher：到期的 agent 自设提醒注入原会话（Always-on Agents P3，2026-11-16）。

镜像 ``/loop`` watcher（gateway/run_goals.py:_loop_wakeup_watcher）的结构：
- 粗节拍扫描（默认 15s），按 profile 分 scope；
- 到期只提交 admission（``admit_route_wake``），不直接跑 agent——定时器与执行解耦；
- 会话忙则顺延（下一 tick 重试），不排队抢跑；
- claim（active→firing）先于注入，崩溃恢复把陈旧 firing 重置为 active（at-most-once 注入，
  避免无限重放重复打扰）。
"""

from __future__ import annotations

import asyncio
import logging
import time
from contextlib import suppress
from typing import Optional

logger = logging.getLogger("gateway.run")


class GatewayFollowupsMixin:
    async def _followup_watcher(self, interval: float = 15.0) -> None:
        """Fire due follow-ups for idle gateway sessions into their ORIGINAL conversation.

        A follow-up is one-shot: claim → inject → fired. Failures retry up to 3 attempts,
        then park as ``failed`` (never spin forever). Multiplex: scans every served profile's
        store under its own runtime scope, like the loop watcher."""
        from gateway.run import _async_profile_runtime_scope, _resolve_handoff_watch_scopes
        from gateway.run_idle_gates import profile_has_active_followup
        from hermes_cli.followups import recover_stale_firing

        await asyncio.sleep(5)  # let platforms finish connecting
        warned_no_route: set = set()

        # 崩溃遗留的 firing 行重置为 active（否则永远卡在 firing）。
        try:
            await self._run_in_executor_with_context(recover_stale_firing)
        except Exception:  # noqa: BLE001 - recovery is best-effort
            logger.debug("followup: stale-firing recovery failed", exc_info=True)

        def _scope(profile_home):
            if profile_home is not None:
                return _async_profile_runtime_scope(profile_home)
            from tui_gateway.launch_profile_policy import async_launch_profile_scope_if_multiplexed
            return async_launch_profile_scope_if_multiplexed()

        async def _scan_one_store(profile_name: Optional[str]) -> None:
            from hermes_cli.followups import list_due_followups

            await self._warm_goals_session_db("followup wakeup")
            due = await self._run_in_executor_with_context(list_due_followups)
            for state in due:
                await self._followup_fire_one(state, warned_no_route, profile_name)

        while self._running:
            try:
                for profile_name, profile_home in await _resolve_handoff_watch_scopes(self):
                    if profile_home is not None and not await self._run_in_executor_with_context(
                            profile_has_active_followup, profile_home):
                        continue
                    async with _scope(profile_home):
                        await _scan_one_store(profile_name)
            except Exception as exc:  # noqa: BLE001 - one bad store must not stop the watcher
                logger.debug("followup watcher error: %s", exc)
            await asyncio.sleep(interval)

    async def _followup_fire_one(self, state, warned_no_route: set, profile: Optional[str] = None) -> None:
        """Inject one due follow-up into its original session, applying every deferral rule."""
        from hermes_cli.followups import claim_followup, mark_fired, release_followup

        route = state.route or {}
        platform_name = route.get("platform", "")
        chat_id = route.get("chat_id", "")
        if not platform_name or not chat_id:
            return  # 无路由（CLI/TUI 创建时已拒绝，防御旧数据）
        profile = route.get("profile") or profile
        adapters = self._adapters_for_profile(profile)
        adapter = next((a for p, a in adapters.items() if p.value == platform_name), None)
        if adapter is None:
            if state.id not in warned_no_route:
                warned_no_route.add(state.id)
                logger.debug(
                    "followup: no adapter for platform %r (session %s, profile %s)",
                    platform_name, state.session_id, profile,
                )
            return

        source = self._build_process_event_source({
            "session_key": "",
            "platform": platform_name,
            "chat_id": chat_id,
            **{k: route.get(k, "") for k in ("chat_type", "thread_id", "user_id", "user_name")},
        })
        if source is None:
            return
        if profile and not getattr(source, "profile", None):
            source.profile = profile
        session_key = None
        with suppress(Exception):
            session_key = self._session_key_for_source(source)
        if session_key and session_key in self._running_agents:
            return  # busy — stays due, next scan retries

        claimed = await self._run_in_executor_with_context(claim_followup, state.id)
        if claimed is None:
            return  # already claimed/fired/cancelled
        try:
            from gateway.session_automation import admit_route_wake

            logger.info(
                "followup %s firing — session=%s platform=%s chat=%s",
                claimed.id, claimed.session_id, platform_name, source.chat_id,
            )
            if not await admit_route_wake(
                    self, adapter, source, claimed.prompt, "followup",
                    metadata={"followup_id": claimed.id, "followup_session": claimed.session_id}):
                await adapter.handle_message(self._synthetic_prompt_event(source, claimed.prompt, internal=True))
            await self._run_in_executor_with_context(mark_fired, claimed.id)
        except Exception as exc:  # noqa: BLE001 - release and retry next tick
            logger.warning("followup injection failed for %s: %s", claimed.id, exc)
            with suppress(Exception):
                await self._run_in_executor_with_context(release_followup, claimed.id, str(exc))
