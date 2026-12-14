"""Deferred-approval watcher：用户答复延迟审批后唤醒原会话（Always-on Agents P6）。

数据源：``tools/deferred_calls``（``<HERMES_HOME>/approvals/deferred.json``）＋
studio-file-approval 响应文件（``responses/<request_id>.json``）。每次 tick：
1) 过期 pending → 标 expired 并向原会话注入一次「未批准」告知；
2) 已答复 pending → settle（先到先得）→ 注入「用户已批准/拒绝」事件。

注入走 ``admit_route_wake``（与 followup/loop 同构）：不直接跑 turn，交给会话 authority 排队。
"""

from __future__ import annotations

import asyncio
import logging
from contextlib import suppress
from typing import Optional

logger = logging.getLogger("gateway.run")


class GatewayDeferredApprovalMixin:
    async def _deferred_approval_watcher(self, interval: float = 10.0) -> None:
        from gateway.run import _async_profile_runtime_scope, _resolve_handoff_watch_scopes
        from tools.deferred_calls import expire_deferred, list_deferred, read_response, settle_deferred

        await asyncio.sleep(5)
        warned_no_route: set = set()

        def _scope(profile_home):
            if profile_home is not None:
                return _async_profile_runtime_scope(profile_home)
            from tui_gateway.launch_profile_policy import async_launch_profile_scope_if_multiplexed
            return async_launch_profile_scope_if_multiplexed()

        while self._running:
            try:
                for profile_name, profile_home in await _resolve_handoff_watch_scopes(self):
                    async with _scope(profile_home):
                        await self._deferred_scan_one(profile_name, warned_no_route)
            except Exception as exc:  # noqa: BLE001 - one bad store must not stop the watcher
                logger.debug("deferred-approval watcher error: %s", exc)
            await asyncio.sleep(interval)

    async def _deferred_scan_one(self, profile_name: Optional[str], warned_no_route: set) -> None:
        """一个 profile store 的一轮扫描（792 可测性提升：从 watcher 闭包提为方法，行为不变）。"""
        from tools.deferred_calls import expire_deferred, list_deferred, read_response, settle_deferred

        # 1) 过期处置（标记 + 一次告知）
        expired = await self._run_in_executor_with_context(expire_deferred)
        for record in expired or []:
            await self._deferred_wake(
                record, "expired",
                f"此前的审批请求已超时未被回答（{record.get('tool') or '操作'}："
                f"{record.get('preview') or ''}）。不要重试该操作；继续其他工作或等待用户指示。",
                warned_no_route, profile_name,
            )
        # 2) 答复处置
        for record in await self._run_in_executor_with_context(list_deferred, "pending"):
            response = await self._run_in_executor_with_context(
                read_response, str(record.get("request_id") or ""),
            )
            if not response:
                continue
            choice = str(response.get("choice") or "").strip().lower()
            settled = await self._run_in_executor_with_context(
                settle_deferred, record["id"], choice, by=str(response.get("by") or ""),
            )
            if settled is None:
                continue  # 已被别处裁决
            approved = settled.get("status") == "approved"
            text = (
                f"用户已批准你此前挂起的操作（{settled.get('tool') or '操作'}："
                f"{settled.get('preview') or ''}，决定={settled.get('decision')}）。"
                "可继续执行；若已不再需要，说明并跳过。"
                if approved else
                f"用户拒绝了此前挂起的操作（{settled.get('tool') or '操作'}："
                f"{settled.get('preview') or ''}）。不要重试；说明影响并给出替代方案或等待用户指示。"
            )
            await self._deferred_wake(settled, settled.get("status", ""), text, warned_no_route, profile_name)

    async def _deferred_wake(self, record: dict, outcome: str, text: str,
                             warned_no_route: set, profile: Optional[str] = None) -> None:
        """向记录的原会话注入答复事件（无路由/无 adapter 时只告警一次）。"""
        route = record.get("route") or {}
        platform_name = route.get("platform", "")
        chat_id = route.get("chat_id", "")
        if not platform_name or not chat_id:
            if record.get("id") not in warned_no_route:
                warned_no_route.add(record.get("id"))
                logger.debug("deferred-approval: no route (id=%s)", record.get("id"))
            return
        profile = route.get("profile") or profile
        adapters = self._adapters_for_profile(profile)
        adapter = next((a for p, a in adapters.items() if p.value == platform_name), None)
        if adapter is None:
            if record.get("id") not in warned_no_route:
                warned_no_route.add(record.get("id"))
                logger.debug("deferred-approval: no adapter for %r", platform_name)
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
        try:
            from gateway.session_automation import admit_route_wake

            if not await admit_route_wake(
                    self, adapter, source, text, "deferred-approval",
                    metadata={"deferred_id": record.get("id", ""), "outcome": outcome}):
                await adapter.handle_message(self._synthetic_prompt_event(source, text, internal=True))
            logger.info("deferred-approval %s woke session %s (%s)",
                        record.get("id"), record.get("session_key"), outcome)
        except Exception as exc:  # noqa: BLE001 - wake failure is logged, not retried
            logger.warning("deferred-approval wake failed for %s: %s", record.get("id"), exc)
            with suppress(Exception):
                pass
