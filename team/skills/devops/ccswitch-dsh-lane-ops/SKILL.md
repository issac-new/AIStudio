---
name: ccswitch-dsh-lane-ops
description: "Use when 给 cc-switch 的 dsh lane 增改 provider。"
version: 1.0.0
author: Hermes Agent
license: MIT
metadata:
  hermes:
    unattended: confirm
    tags: [cc-switch, dsh, deepseek-harness, provider, llm-routing]
---

# cc-switch dsh lane（DeepSeek Harness 分页）运维

## When to Use

- 给 cc-switch 的 dsh lane（DeepSeek Harness 分页）新增/修改/删除 provider
- dsh 侧 provider 不生效、被遮蔽，或 cc-switch dsh 分页拒管供应商
- dsh 相关 profile/credentials 结构排查

## 机制（与 claude/codex 等 lane 不同）

dsh lane 是**配置同步型**，不走 15721 代理：cc-switch 把 provider 写进 dsh 自己的配置文件，DB 行（`providers.app_type='dsh'）只是 list() 时从 native 同步的缓存。

权威落点三处（缺一不可）：
1. `~/.dsh/profiles/{web,desktop,headless,acp}/cordis.patch.yml` → `llm-pi-ai.config.providers.<id>`（native 格式）
2. `~/.dsh/.credentials.yaml` → `refs.CC_SWITCH_DSH_<ID大写下划线>`（真实 key；profile 里只写 `apiKeyEnv` 引用）
3. cc-switch DB `providers` 表 5 列关键：`id`（小写连字符，禁 `deepseek-official`）、`app_type='dsh'`、`settings_config`（编辑器格式，sync 会重写）、`meta='{"liveConfigManaged":true}'`

## native 格式（pi-ai 词汇）

```yaml
sglm:
  displayName: SGLM
  api: anthropic-messages        # 或 openai-completions / openai-responses
  baseURL: https://open.bigmodel.cn/api/anthropic   # pi-ai 自动拼 /v1/messages
  apiKeyEnv: CC_SWITCH_DSH_SGLM
  models:
    - id: glm-5.3
      contextWindow: 1048576
      reasoningEfforts: {off: null, low: low, medium: medium, high: high}
```

- effort 名枚举：off/minimal/low/medium/high/xhigh/max；值 string|null（`enabled` 也合法）
- 端点格式参考：bigmodel=anthropic-messages@`/api/anthropic`；kimi coding=anthropic-messages@`api.kimi.com/coding`
- schema 权威源：`dsh --profile web --dump-config-schema`
- 坑与验证链：home 层 llm-pi-ai config 整体遮蔽 profile 层（cc-switch 拒管）；真实 key 在 DB 是明文但 sqlite3 CLI 输出被运行时脱敏，用 python 读；desktop profile 禁 CLI dump（Electron 独占），用 web/headless 验证；dsh-tui profile 不归 cc-switch 管，需手动同步抄；备份必须在改写前 cp（改写后 cp 会把新内容当备份，20261109 踩过）
- 验证：`dsh --profile web --dump-config | sed -n '/- id: llm-pi-ai/,/^- id: /p' | grep -E '^      [a-z0-9]+:'` 列出全部 provider id 即 rc=0；key 有效性不必另测，同 key 同端点在 claude/codex lane 日志有活证据
- DB 直写纪律：写前在线备份 `.backup`；settings_config 编辑器格式对齐 `dsh_config.rs get_providers_from` 产出；is_current/in_failover_queue 置 0（非代理 lane 无队列概念）
