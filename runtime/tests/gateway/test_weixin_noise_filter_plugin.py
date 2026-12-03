"""weixin-noise-filter 插件守门（P7：树内补丁 794 退役后的外置插件恢复）。

被测物＝runtime/host-patches/weixin-noise-filter/（部署到各 hermes home 的
plugins/ 目录的正本）。判定委托 vendor/hermes-agent 的 gateway.noise_filter
（宿主树的同一文件经 runtime-manifest 分发），档位同原 794：只拦高置信度
基础设施噪声，fail-open。

覆盖四条验收：开关关=不拦；stt 失败占位符=拦；正常消息=放行；判定模块缺席
fail-open。另守两 条边界：非 weixin 平台零介入；清单声明的钩子名必须仍在
宿主 SDK 的 VALID_HOOKS 内（上游改名即测试红，防止静默失联）。
"""

from __future__ import annotations

import ast
import importlib.util
import sys
import types
from pathlib import Path

_WORKTREE = Path(__file__).resolve().parents[3]  # runtime/tests/gateway/<file> → 仓根
if str(_WORKTREE) not in sys.path:
    sys.path.insert(0, str(_WORKTREE))

_PLUGIN_DIR = _WORKTREE / "runtime" / "host-patches" / "weixin-noise-filter"


def _load_plugin():
    """按部署形态（目录＋__init__.py）加载插件模块，测的是出厂物本身。"""
    spec = importlib.util.spec_from_file_location(
        "weixin_noise_filter_under_test", _PLUGIN_DIR / "__init__.py")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def _weixin_event(text: str):
    return types.SimpleNamespace(
        source=types.SimpleNamespace(
            platform=types.SimpleNamespace(value="weixin"), chat_id="o9cq806MfkZq"),
        text=text,
    )


class TestGate:
    """四条验收：开关 / stt 占位符 / 正常消息 / fail-open。"""

    def test_switch_off_passes_everything(self, monkeypatch):
        plugin = _load_plugin()
        monkeypatch.setenv("WEIXIN_NOISE_FILTER", "false")
        # 心跳在开关开时必拦（见下条），关掉后必须放行
        assert plugin._gate(_weixin_event("heartbeat")) is None

    def test_switch_on_blocks_heartbeat(self, monkeypatch):
        plugin = _load_plugin()
        monkeypatch.delenv("WEIXIN_NOISE_FILTER", raising=False)
        result = plugin._gate(_weixin_event("heartbeat"))
        assert result == {"action": "skip", "reason": "weixin-noise:heartbeat_exact"}

    def test_stt_failure_placeholder_is_blocked(self, monkeypatch):
        plugin = _load_plugin()
        monkeypatch.delenv("WEIXIN_NOISE_FILTER", raising=False)
        result = plugin._gate(_weixin_event("[语音]"))
        assert result is not None and result["action"] == "skip"
        assert result["reason"] == "weixin-noise:stt_failure"

    def test_normal_message_passes(self, monkeypatch):
        plugin = _load_plugin()
        monkeypatch.delenv("WEIXIN_NOISE_FILTER", raising=False)
        # 原 794 行为探针同款：正常中文短消息不过度拦截
        assert plugin._gate(_weixin_event("好")) is None
        assert plugin._gate(_weixin_event("在吗")) is None
        assert plugin._gate(_weixin_event("孩子今天表现不错")) is None

    def test_missing_judge_fails_open(self, monkeypatch):
        plugin = _load_plugin()
        monkeypatch.delenv("WEIXIN_NOISE_FILTER", raising=False)
        # 判定模块缺席（gateway 包与 noise_filter 子模块都不可导入）→ 放行，不抛错。
        # 子模块项也要屏蔽：同进程先前的用例已把 gateway.noise_filter 灌进 sys.modules。
        monkeypatch.setitem(sys.modules, "gateway", None)
        monkeypatch.setitem(sys.modules, "gateway.noise_filter", None)
        assert plugin._gate(_weixin_event("heartbeat")) is None


class TestBoundaries:
    """平台边界与清单契约。"""

    def test_non_weixin_platform_untouched(self, monkeypatch):
        plugin = _load_plugin()
        monkeypatch.delenv("WEIXIN_NOISE_FILTER", raising=False)
        event = types.SimpleNamespace(
            source=types.SimpleNamespace(
                platform=types.SimpleNamespace(value="telegram"), chat_id="123"),
            text="heartbeat",
        )
        assert plugin._gate(event) is None

    def test_empty_text_untouched(self, monkeypatch):
        plugin = _load_plugin()
        monkeypatch.delenv("WEIXIN_NOISE_FILTER", raising=False)
        assert plugin._gate(_weixin_event("")) is None

    def test_manifest_hook_is_in_host_valid_hooks(self):
        """清单声明的钩子必须在宿主 SDK 的 VALID_HOOKS 里——上游改名词即此处红。"""
        import hermes_yaml  # noqa: F401  vendor 树在位；缺失会让上一行 import 失败而非静默
        from hermes_cli.plugins_manifest import parse_manifest_file

        manifest = parse_manifest_file(_PLUGIN_DIR / "plugin.yaml", _PLUGIN_DIR, "user", "")
        assert manifest is not None, "plugin.yaml 解析失败"
        assert manifest.name == "weixin-noise-filter"
        assert manifest.kind == "standalone"
        assert manifest.provides_hooks == ["pre_gateway_dispatch"]

        # 从 vendor hermes_cli/plugins.py 源码静态取 VALID_HOOKS 集合字面量
        # （整包 import hermes_cli.plugins 在测试环境过重，AST 取值零依赖）。
        source = (_WORKTREE / "vendor" / "hermes-agent" / "hermes_cli" / "plugins.py").read_text(
            encoding="utf-8")
        tree = ast.parse(source)
        valid_hooks = None
        for node in tree.body:
            targets = ()
            value = None
            if isinstance(node, ast.Assign):
                targets, value = node.targets, node.value
            elif isinstance(node, ast.AnnAssign) and node.value is not None:  # `VALID_HOOKS: set[str] = {...}`
                targets, value = (node.target,), node.value
            if any(isinstance(t, ast.Name) and t.id == "VALID_HOOKS" for t in targets):
                valid_hooks = ast.literal_eval(value)
                break
        assert valid_hooks is not None, "vendor plugins.py 里找不到 VALID_HOOKS"
        assert "pre_gateway_dispatch" in valid_hooks
