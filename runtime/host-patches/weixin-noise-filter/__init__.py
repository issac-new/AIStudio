"""weixin-noise-filter — 网关级 weixin 基础设施环境噪声过滤（AIStudio P7 恢复）。

原载体是 AIStudio 树内补丁 794（plugins/platforms/weixin/adapter.py 入站拦截），
上游 v0.23.6 把 weixin 平台外移为 official plugin 后退役。本插件经
``pre_gateway_dispatch`` 钩子在等价语义位置（adapter 产事件之后、auth/agent
turn 之前）恢复判定；不改官方插件任何文件——官方插件升级不会冲掉本插件。

判定单一事实源：``gateway.noise_filter.noise_reason``（宿主树在位）。weixin
档位与原补丁一致：enable_decrypt=False、enable_sync_replay=False、
enable_stt_failure=True、enable_recall=False。总开关 WEIXIN_NOISE_FILTER
（默认开）与单类开关 {WEIXIN_NOISE_FILTER_<CLASS>} 均由共享模块读取，本插件
不重复实现。

fail-open：判定模块缺席、回调抛错一律放行——噪声浪费的是 token，误拦丢的
是消息。

覆盖边界（相对原 794 的已知差异）：
  - 空闲路径入站（含排队 follow-up 排空后重入 _handle_message）全过门；
  - 会话忙碌期间的 steer 直入运行中 turn、共享运行时 busy burst 合入两条
    路径不触发 pre_gateway_dispatch，噪声可能漏过（合批先行同理：噪声块与
    真实块在 0.3s 静默窗内合并后按合并文本判定，方向为放行）。
"""

from __future__ import annotations

import logging

logger = logging.getLogger(__name__)

HOOK_NAME = "pre_gateway_dispatch"
_PLATFORM = "weixin"
_PREVIEW_MAX = 60   # 日志预览上限：不落消息原文全文
_CHATID_MAX = 8     # chat_id 只留前缀，避免完整会话标识进日志


def _noise_reason(text: str):
    """委托共享判定；模块缺席或抛错返回 None（fail-open）。"""
    try:
        from gateway.noise_filter import noise_reason
    except Exception:
        return None
    try:
        return noise_reason(
            text,
            _PLATFORM,
            enable_decrypt=False,      # weixin 非 E2EE，无加密占位符噪声
            enable_sync_replay=False,  # weixin 轮询模式，无同步重放
            enable_stt_failure=True,   # weixin 语音转文字失败占位符常见
            enable_recall=False,       # weixin 撤回走系统事件，非文本噪声
        )
    except Exception:
        logger.warning("weixin-noise-filter: noise_reason failed; fail-open", exc_info=True)
        return None


def _gate(event, **_kwargs):
    """``pre_gateway_dispatch``：只看 weixin 文本入站；命中高置信度噪声 → skip 丢弃。"""
    try:
        source = getattr(event, "source", None)
        platform = getattr(source, "platform", None)
        platform_name = getattr(platform, "value", platform)
        if platform_name != _PLATFORM:
            return None  # 非 weixin 平台零介入
        text = getattr(event, "text", None)
        if not text:
            return None
        reason = _noise_reason(text)
        if not reason:
            return None
        chat_id = str(getattr(source, "chat_id", "") or "unknown")[:_CHATID_MAX]
        logger.info(
            "[weixin-noise-filter] dropping %s noise chat=%s: %.60r",
            reason, chat_id, str(text)[:_PREVIEW_MAX],
        )
        return {"action": "skip", "reason": f"weixin-noise:{reason}"}
    except Exception:
        logger.warning("weixin-noise-filter: gate failed; fail-open", exc_info=True)
        return None


def register(ctx) -> None:
    """插件入口：注册网关入站策略钩子。"""
    ctx.register_hook(HOOK_NAME, _gate)
