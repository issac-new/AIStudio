---
name: model-channel-lifecycle-orch
description: "Use when 模型路由变更或通道挂起诊断：lane 契约、接管重写、辅助面计数验证、停滞恢复。"
tags: [cc-switch, hermes-lane, model-routing, stall-recovery, session-rotation, orchestrator]
metadata:
  hermes:
    unattended: confirm
---

# 模型通道生命周期（orchestrator 本域补充件）

> **权威源声明**：路由归属/选点/模型名语义权威在 default `ccswitch-routing-semantics-orch`（归并目标 `cc-switch-monitoring`）；长会话压缩纪律在 `long-session-hygiene`；崩溃定类在 `kanban-worker-crash-triage-orch`；provider 路由诊断在 `provider-route-diagnostics`。本件只载 default 件不可写（symlink 归属 default，skill_manage 拒写）期间在本域沉淀的增量；default 侧下次编辑对应件时按文末归并清单吸收，吸收后本件退役。

## 总是被需要的规则

1. **Hermes lane 契约是舰队裁决，勿"修好"它**：各 profile 的 `cc-switch-route` 条目 = cc-switch **hermes lane**，契约 = `api_mode: codex_responses` + `base_url: http://127.0.0.1:15721/hermes/v1`（Responses 在 `/hermes/v1/responses`）。Responses 失败时 Hermes 网关内建 api_mode 降级自动落 `/hermes/v1/chat/completions`——禁手工改 api_mode 去"加"兜底。
2. **根路径 ≠ hermes lane**：把该条目 base_url 指到代理根路径并配 anthropic_messages，不是给 hermes 流量开 anthropic lane，而是并入 claude 组被 provider env `ANTHROPIC_MODEL` 强改一切请求名（aux `glm-5.3-flash` 静默变 `served model: glm-5.3`）。签名 = 只有 aux 请求被改写、主模型正常。lane 归属以 `proxy_request_logs JOIN providers` 的 `app_type` 为准，不信 `[Claude]`/`[Codex]` wire-format 日志标签。
3. **cc-switch 重启会接管重写 Hermes 侧条目**：app 启动按 db 中 hermes 组 provider 的 `settings_config`（base_url/api_mode/models catalog）重写各 profile 的 `cc-switch-route` 块。手工改这条是暂态，**lane 真实配置权威在 cc-switch db**；反向地，db catalog 增改可经接管传进 Hermes 白名单。
4. **每条 GLM 线 catalog 同含主档与 flash**：XGLM/SGLM/CGLM 的 `settings_config.models` 都须同含 `glm-5.3` 与 `glm-5.3-flash`——接管把 db catalog 传进 Hermes 白名单，缺行则切线/failover 后 aux flash 被拑。
5. **辅助面验证走计数不走抽查**：aux 13 键统一 `glm-5.3-flash`@cc-switch-route 后，逐 profile 断言：

```python
# execute_code — fleet 级 aux 钉与 lane 契约一次验完
import yaml, pathlib
n_aux = n_lane = n = 0
for f in sorted(pathlib.Path('~/.hermes/profiles').expanduser().glob('*/config.yaml')):
    if f.parent.name in ('_shared', '.deleted'): continue
    n += 1; cfg = yaml.safe_load(open(f))
    n_aux += sum(1 for v in (cfg.get('auxiliary') or {}).values()
                 if isinstance(v, dict) and v.get('model') == 'glm-5.3-flash')
    for cp in cfg.get('custom_providers', []):
        if cp.get('name') == 'cc-switch-route':
            n_lane += (cp.get('api_mode') == 'codex_responses'
                       and cp.get('base_url', '').endswith('/hermes/v1')
                       and 'glm-5.3-flash' in (cp.get('models') or {}))
print(f"profiles={n} aux_flash={n_aux}(期望 13×{n}) lane_ok={n_lane}(期望 {n})")
```

   aux 钉在 `shared_config.auxiliary`（源头）与产品层两处——只改产品层会被 regenerate 洗回；源头漂移先扫再改（见 model-fleet-migration Step 1）。
5b. **终验解析器必须与生产同款**：批量改 config 后的复验必须用 `hermes_yaml.safe_load`（hermes venv python，ruamel 严格模式，重复键报错）——PyYAML 宽松模式静默吞重复键造成假绿（2026-11-09 实证：regex 删条目时块尾 6 空格缩进行未被 `\1  \S` 匹配删净，残键被解析进上一条目 extra_body，47 profile 重复键假绿终验，网关 fallback 报 internal error）。删 YAML 列表块的 regex 必须覆盖块内所有子缩进行（含比块键更深的多级缩进）。
6. **served-model 冒烟按 lane 发**：hermes lane 走 `POST http://127.0.0.1:15721/hermes/v1/responses`（codex Responses 形态）；根路径 `/v1/messages` 是 claude lane——用它验证 cc-switch-route 流量 = 验错组。透传铁证 = 代理日志最新行 `model == request_model`：

```bash
sqlite3 file:$HOME/.cc-switch/cc-switch.db?mode=ro \
  "SELECT model, request_model, status_code FROM proxy_request_logs WHERE app_type='hermes' ORDER BY rowid DESC LIMIT 2"
```

## 停滞检测与恢复（流/worker/会话轮换三面）

### 流挂起窗口：loopback 代理 ≠ 本地供应商

Hermes 按 endpoint 分类选流超时档：loopback base_url 吃本地档的宽限零数据容忍（默认 `local_stream_stale_timeout: 900`s——本意给本地模型 prefill 留宽限）。**loopback 代理转发远端上游不适用该档**：上游断流 = 每次 900s × 重连次数（15–45 分钟死窗）。代理在 loopback、上游在远端时，全部 profile config 的 agent 节设 `local_stream_stale_timeout: 60`，批量推带计数断言。上游建连超时 504 是 cc-switch 层（自带 failover 兜）；Hermes 侧超时兜的是「请求已发、流永不说话」形态，504 处理覆盖不到它。

### worker 挂起例外：三信号全绿仍可能挂死

心跳照跳 + 状态 `Ss` + 零失败也可能是模型通道挂起空等——挂起点在网络读上，心跳由独立计时器维持。运行时长异常（≥30 分钟）时加验两判据再报「推进中」：① `ps -p <pid> -o cputime`——长时长仅秒级 CPU（≈0.1%）= 零计算纯空等；② workspace 零产物 + run 日志仅 Session 头零工具调用 = 空等实锤。判定后：TERM 可能不生效（网络调用中不处理信号）→ 升级 `kill -9`；零产物 = 零损失，杀掉即触发 dispatcher 立即重派；重派前先在卡上 comment 留分步作战指令（先最小验证步、再主体、最后收口）降低复挂概率。

### Gateway session_rotation（长会话轮换）

配置节 `session_rotation`（网关每回合热读，`hermes config set session_rotation.mode auto` 改完即生效）：`mode: off|report|auto` + `soft_rotate_tokens`（默认 60K）。`report` 只提示不动作；`auto` 才写交接检查点 → 轮换 → 新会话首回合注入。**soft_rotate_tokens 不是感受参数**：默认 60K 贴着实测上游截断下界留余量（通道上下文涨到 76K–241K 区间后流挂起）——上调前先复测当前通道大上下文行为拿到新截断证据，没证据就上调是拆防线。验证陷阱：state.db `sessions.input_tokens` 是全会话各轮**累计**不是单次 prompt 峰值，拿它否定「单轮 X 起截断」是口径错误；单轮峰值从 LLM 请求日志按轮取。

## 归并清单（default 侧执行后本件退役）

- 规则 1–4 → `ccswitch-routing-semantics-orch` 新增规则（其规则 2 的「原样透传」需补「根路径并入 claude 组」反例）或 `cc-switch-monitoring` §2b。
- 规则 5–6 → `model-fleet-migration` Step 6 冒烟改 lane 化（其 curl 仍指根路径）、Step 7 aux 表换 flash 裁决 + 计数验证。
- 流挂起节 → `provider-route-diagnostics` 新增 Stream-hang windows 节。
- worker 挂起例外 → `kanban-worker-crash-triage-orch` 三信号节后加挂起例外小节（其三信号是必要非充分）。
- session_rotation 节 → `long-session-hygiene` 新增 Gateway session_rotation 节。
