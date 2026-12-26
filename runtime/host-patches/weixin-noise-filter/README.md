# weixin-noise-filter 宿主插件（P7 恢复）

## 缘由

AIStudio 树内补丁 794（`patches/794-agent-weixin-noise-filter-persist.patch`）在
weixin 平台 adapter 收到文本消息、进入 agent turn 之前调用共享判定
`gateway.noise_filter.noise_reason(body, "weixin", enable_decrypt=False,
enable_sync_replay=False, enable_stt_failure=True, enable_recall=False)` 拦截
高置信度基础设施噪声（省 token），总开关 `WEIXIN_NOISE_FILTER`（默认开）。
上游 hermes-agent v0.23.6 把 weixin 外移为 official plugin，树内无落点，794
随宿主升级批（规格 2026-12-03-host-upgrade-v0236 D1）退役，过滤随之失效。

本目录是恢复件正本：**独立本地插件**（非官方插件补丁），经插件 SDK 的
`pre_gateway_dispatch` 网关入站策略钩子在等价语义位置恢复判定。不改官方
插件任何文件——官方插件升级不会冲掉本插件。

## 机制

- 钩子：`pre_gateway_dispatch`（`hermes_cli/plugins.py` VALID_HOOKS；触发点
  `gateway/run_inbound.py` `_hm_admit_event` → `gateway/run_inbound_hooks.py`
  `_hm_pre_gateway_dispatch_hook`，先于 auth/pairing；返回
  `{"action": "skip"}` 即丢弃，无 agent 回复、无配对流程）。
- 判定：委托宿主树 `gateway/noise_filter.py`（runtime-manifest 分发的同一
  文件），weixin 档位同原 794。开关全部在共享模块内读取：
  `WEIXIN_NOISE_FILTER`（总开关，默认开）、`WEIXIN_NOISE_FILTER_<CLASS>`。
- fail-open：判定模块缺席或回调抛错一律放行。
- 日志：被拦消息打一行 INFO（原因类别 + chat_id 前 8 字符 + 原文前 60 字符），
  格式 `[weixin-noise-filter] dropping <reason> noise chat=…: …`。

### 与收件箱补丁的共存（2026-12-03 同日他会话「Durable inbound inbox」）

该补丁改的是官方插件 `~/.hermes/plugins/weixin/adapter.py`（入站先 fsync 到
`<account>.inbox.jsonl`，`_process_message_safe` 的 finally 里移除）。本插件
零触碰该目录任何文件，共存为机制性保证。被本插件 skip 的消息与原 794 的
adapter 内 `return` 同义：`_process_message` 正常走完 → finally 移除收件箱
记录（视同已处理），不会滞留重放。

### 覆盖边界（相对原 794 的已知差异）

- 覆盖：空闲路径入站全过门；忙碌排队的 follow-up 排空后重入
  `_handle_message`，同样过门（`gateway/platforms/base.py`
  `_spawn_drain_task` → `_process_message_background` → message handler）。
- 不覆盖：会话忙碌期间 steer 直入运行中 turn 的文本、共享运行时 busy burst
  合入（`gateway/session_ingress_burst.py` `dispatch_busy_burst`）——这两条
  路径不触发 `pre_gateway_dispatch`，噪声可能漏过。
- 合批先行：weixin 文本合批（0.3s 静默窗）先于钩子，噪声块与真实块合并后
  按合并文本判定，方向为放行（fail-open 向）。

## 生效面（2026-12-03 部署）

weixin 适配器实际运行在根网关进程（multiplex）的两个 profile home；插件按
home 各部署一份并在该 home 的 `config.yaml` `plugins.enabled` 启用：

| home | 插件目录 | config.yaml |
|---|---|---|
| 根 `~/.hermes` | `~/.hermes/plugins/weixin-noise-filter/` | `~/.hermes/config.yaml`（635 行插入） |
| `profiles/orchestrator` | `…/profiles/orchestrator/plugins/weixin-noise-filter/` | 其 `config.yaml`（135 行插入） |
| `profiles/<private-domain>-orchestrator` | `…/profiles/<private-domain>-orchestrator/plugins/weixin-noise-filter/` | 其 `config.yaml`（128 行插入） |

根 home 的 weixin 平台本身 disabled（`platforms.weixin.enabled: false`），其
插件副本是兜底：将来根作用域重开 weixin 无需再接线。其他 profile 若日后启
用 weixin 平台，需同样部署＋启用本插件（weixin 消息按路由目标 profile 的
插件管理器分发）。

生效需插件发现：进程启动时扫描，**网关重启后生效**（主会话收口集中重启一
次）。仓内守门测试：`runtime/tests/gateway/test_weixin_noise_filter_plugin.py`
（8 用例：开关关=不拦、stt 占位符=拦、正常消息=放行、判定缺席 fail-open、
非 weixin 零介入、空文本零介入、清单钩子在宿主 VALID_HOOKS 内）。

## 文件 sha256（2026-12-03 落位实测）

```
9d1727f1652ba76a67903465cb123e46709747ad7781544c048fb9a3f77d4925  __init__.py
0cd305766b6ad2e26761fc588a89cdc718958072d22c2a8075d16a19153325e1  plugin.yaml
```

四处副本（本目录＋三个 home）逐字节一致。

## 重新应用

```bash
SRC=/Users/YOURNAME/lab/AIStudio/runtime/host-patches/weixin-noise-filter   # 或对应 worktree
for d in ~/.hermes/plugins ~/.hermes/profiles/orchestrator/plugins ~/.hermes/profiles/<private-domain>-orchestrator/plugins; do
  mkdir -p "$d/weixin-noise-filter" && cp "$SRC/plugin.yaml" "$SRC/__init__.py" "$d/weixin-noise-filter/"
done
# 各 home config.yaml 的 plugins.enabled 列表追加一行 "    - weixin-noise-filter"
# 幂等判定：文件在位且 enabled 列表含该名即已应用；重启网关后生效
```

## 回滚

1. 三份 config.yaml 还原备份 `config.yaml.bak-20261203-noise`（或从
   `plugins.enabled` 删去 `weixin-noise-filter` 一行）。
2. 删除三份 `plugins/weixin-noise-filter/` 目录。
3. 重启网关。回滚不影响收件箱补丁与官方插件任何文件。
