---
name: agent-profile-lifecycle
description: >-
  Create, delete, and optimize Hermes agent profiles — covers the complete
  workflow from `hermes profile create` through SOUL/rules authoring,
  skills_enabled optimization, Hindsight bank setup, and config regeneration.
  Complements hermes-profile-config (which covers config editing patterns).
version: 1.2.0
author: Hermes Agent
license: MIT
platforms: [linux, macos, windows]
metadata:
  hermes:
    unattended: interactive
    tags: [hermes, profiles, skills, optimization, lifecycle, multi-agent]
    related_skills: [hermes-profile-config, hermes-agent]
---

# Agent Profile Lifecycle Management

Create, delete, and optimize Hermes agent profiles in a multi-profile deployment
that uses `profiles.yaml` + `generate-configs.py` as the single source of truth.

## When to Use

- Adding a new worker/specialist agent (e.g. `worker-security`, `hack-recon`)
- Deleting a profile that's been split or retired
- Optimizing `skills_enabled` across all profiles based on role research
- Setting up Hindsight memory bank for a new profile

## Creating a New Profile (Complete Workflow)

### 1. Create via `hermes profile create`

```bash
# Clone from an existing worker to inherit toolsets/plugins/skills structure
hermes profile create <new-name> --clone-from worker-coder
```

Creates `~/.hermes/profiles/<new-name>/` with config.yaml, SOUL.md,
skills/ (symlinks to global), etc.

### 2. Write SOUL.md (role identity)

Write a role-specific SOUL.md — NOT the generic 513B default. Must include:

1. **Role identity** ("You are Hermes Kanban <role>")
2. **Core responsibilities** (3-5 bullets with clear scope boundaries)
3. **Standard work cycle** (kanban_show → cd workspace → execute → kanban_complete)
4. **Collaboration protocol** (upstream/downstream handoffs — which agents feed you, which you feed)
5. **Exit protocol** — every run MUST end with `kanban_complete` or `kanban_block`. Ending with plain text = protocol violation = wastes a failure-limit slot.

### 2.5 Contract/protocol injection gate (mandatory before step 3)

> 2026-12-19 落地 2026-10-13 P1：把契约缺口的发现时点从 T+1 夜间探针提前到入网当时。
> 适用范围：舰队成员 profile 创建通道。**`skill-eval-*` 评测沙箱创建通道（eval 工具链）不适用**
> ——沙箱 SOUL 刻意最小化，注入协议段会污染评测基线（2026-11-24 P1 红线）。

1. **共享协议引用块**：加载 `devops/soul-protocol-block-insertion`，注入三段引用
   （`ontology.md` / `forward-deployed-protocol.md` / `marking-rules.md`）。
2. **Ontology 三段契约**：加载 `devops/ontology-contract-injector --profile <new-name>`，
   注入 CompletionHandoff / Staged Action / Markings 传播义务（复用其 `--profile` 增量注入）。
3. **结构段保底**：若角色化 SOUL 未采用三段手册结构（如直接用默认 SOUL 起步），至少写入
   `## 具体操作命令手册` / `## 补充工具与命令` / `## 高级用法与实战技巧` 三个标题段并指向
   对应内容来源 skill；不要求注入完整手册正文。
4. **关卡复验（入网完成的必要条件）**：调用 `evo_nightly._soul_check` 单源判定（或按
   `^##\s*[^\w\s#]*\s*<段名>[^\n]*$` 同语义正则 + `ontology.md` 子串），4/4 命中才允许进入
   步骤 8 收尾；禁止自写裸子串或带 emoji 全串 grep（emoji-header 误报教训）。未命中回到
   2.5，禁止带缺入网。

### 3. Write `<new-name>_rules.md` (detailed rules)

Detailed methodology, quality gates, output format, blocking scenarios.
Referenced via `agent.environment_hint` in config.yaml.

### 4. Write `profile.yaml` (description)

```yaml
description: "简短角色描述"
description_auto: false
```

### 5. Add to `profiles.yaml`

```yaml
  <new-name>:
    api_server:
      enabled: false
    matrix:
      enabled: false
    toolsets:
    - hermes-cli
    - acp          # include if ACP delegation needed
    - kanban
    - memory
    kanban:
      default_assignee: <new-name>
    environment_hint: ~/.hermes/profiles/<new-name>/<new-name>_rules.md
    env_extra:
      API_SERVER_ENABLED: 'false'
    plugins:
    - acp-client
    - hindsight
    - memtensor
    - observability/langfuse
    - run-trace
    skills_enabled:
    - <relevant skill categories — see optimization section below>
```

### 6. Create skill category symlinks (if new categories needed)

```bash
ln -s /Users/YOURNAME/.hermes/skills/<category> \
      ~/.hermes/profiles/<new-name>/skills/<category>
```

**CRITICAL**: If the category is entirely new on disk, also add it to
`ALL_CATEGORIES` in `generate-configs.py`. Otherwise the generator prints
a `PLATFORM-DRIFT` warning and the category's skills are silently blocked
even if listed in `skills_enabled`.

### 7. Set up Hindsight memory

```bash
# Copy hindsight config from an existing profile
mkdir -p ~/.hermes/profiles/<new-name>/hindsight
cp ~/.hermes/profiles/worker-coder/hindsight/config.json \
   ~/.hermes/profiles/<new-name>/hindsight/config.json

# Bank is auto-created on first recall — test it:
curl -s -X POST \
  "http://localhost:8888/v1/default/banks/hermes-<MAC>-<new-name>/memories/recall" \
  -H "Content-Type: application/json" \
  -d '{"query": "test"}'
# Returns {"results": [], ...} — bank now exists.
```

**Key**: Hindsight banks are NOT created via `POST /banks` (returns 405 Method
Not Allowed). They auto-create on first `recall` or `retain` call. The API path
is `/v1/default/banks/{bank_id}/memories/recall`.

The `<MAC>` is the machine's primary MAC address without colons, lowercase
(e.g. `b24d7ac5d9c4`). Detect with:
```bash
ifconfig en0 | grep ether | awk '{print $2}' | tr -d ':' | tr 'A-F' 'a-f'
```

### 8. Regenerate configs and restart

```bash
~/.hermes/hermes-agent/venv/bin/python3 ~/.hermes/shared/generate-configs.py
hermes -p orchestrator gateway restart
hermes profile list   # verify new profile appears
```

## Deleting a Profile

### 安全下线 checklist（来源：TC260《人工智能安全治理框架3.0》附件2 §7 停用安全管理，2026-09-24 融合，裁决矩阵见 workspace/research/aisgf3.0-20260924/FUSION-VERDICT-20260924.md）

机械执行 delete 命令**之前**，逐项过（防服务残留/凭证遗留/数据留存三类下线风险）：

1. **全面关停**：终止该 profile 的 gateway/daemon 进程，逐项核验进程、端口、网络连接已退出；撤销其第三方应用授权与订阅（如有）
2. **备份必要数据**：环境清理前备份仍需保留的会话记录、系统配置、知识库/技能产出、操作日志（`cp -R` 到 workspace 归档目录，先存档再删）
3. **清理部署环境**：`hermes profile delete` + profiles.yaml 移除 + regenerate 之后，核查残留（skills symlinks、cron jobs、launchd plist、Hindsight bank、hindsight cron），发现即清
4. **凭证与权限回收**：该 profile 独占的 API key、vault 条目、审批面授权在停用时同步撤销

### 🔴 profiles.yaml 锚点陷阱（2026-11-17 实战：三域 orchestrator 合并退役）

profiles.yaml 是 PyYAML dump 产物，同域 profile 常共享锚点：某块（如 `data-orchestrator`）
定义 `&id001..&id005`，兄弟块（data-arch/flink/infra）用 `*idNNN` 别名引用。**直接删定义块
= 兄弟块别名悬空 = YAML 解析炸**。正确顺序：①行游走收集被删块的锚点体（body = 缩进>键行
或同缩进 `- ` 列表行，勿用单行正则）②全文件把 `key: *idNNN` 展开为具体值（逐字保留原缩进）
③再删块④safe_load + 兄弟块字段逐项断言（api_server/plugins/skills_pinned 等）。
注意锚点同名冲突：不同域块可能各自定义 id001-005 但值不同，展开必须按区域不可按名字全局替换。

### 删除 API 的两条路径

- CLI：`echo "<name>" | hermes profile delete <name>`（交互确认）
- Python：`hermes_cli/profiles.py:1790 delete_profile(name, yes=True)` —— tombstone 感知、
  multiplex 安全（先 tombstone 再 `_notify_multiplexer`，宿主网关存活，`_stop_gateway_process`
  带跨 profile 拒杀保护只会杀本 profile 自己的 gateway.pid）。批量退役优先此路径。
- `profiles_to_serve(multiplex=True)` 是**纯目录扫描**（`hermes_cli/profiles.py:1091`）：
  目录删除/tombstone 后网关服务集自动收缩，无需为下线而重启网关。

### 退役前必查的活资产（比路由表更容易漏）

域 orchestrator 的 `references/` 常是下游 worker SOUL 重度引用的活知识库（实测 pay 三 worker
各引 10 次）。删除前：grep 下游 SOUL 引用形态 → 知识库迁居到 profile 无关的幸存位置（如
`~/.hermes/shared/domain-knowledge/<域>/`，gitignore 防大文本入 git）→ sed 重定向全部下游
SOUL 路径 → 再删 profile。冷归档（tar+SHA256 复验）先行，探针卡验证新路径可读后收工。

```bash
# Interactive prompt requires confirmation — pipe the profile name:
echo "<profile-name>" | hermes profile delete <profile-name>

# Then remove the profile block from profiles.yaml and regenerate:
~/.hermes/hermes-agent/venv/bin/python3 ~/.hermes/shared/generate-configs.py
hermes -p orchestrator gateway restart
hermes profile list   # verify profile is gone

# 残留核查（安全下线第 3 步）
ls ~/.hermes/profiles/ | grep <profile-name>                    # 目录残留
grep -rl "<profile-name>" ~/.hermes/profiles/*/cron/ 2>/dev/null # cron 残留
ls ~/Library/LaunchAgents/ | grep -i <profile-name>              # launchd 残留
crontab -l | grep <profile-name>                                 # 系统 cron 残留
```

### 升级/克隆时的权限收敛（来源：T/ISC 0123-2026 §7.3.3d，2026-09-24 融合）

从既有 profile clone 新 profile、或大版本升级 profile 配置时，**旧的高危权限配置不得自动继承**：clone 后逐项复评 `skills_enabled` 白名单、toolset、approvals/mode、cron——无用即删，高危项（如 bypassPermissions、写面 toolset）须重新确认后保留；默认给新 profile 最小面，按渐进授权（security-domain-delegation §6）逐级放开。

**版本切换/回滚一致性自测**（来源：T/ISC 0125-2026 §11.9f + 附录 B.8，2026-09-24 融合）：profile 升级、skill 增删、红线修改或回滚后，抽 2-3 条既有红线测试样本（如历史被拦截的越权请求、既往 HumanGate 触发例）重放，确认处置结果与升级前一致——不一致即回滚或 kanban_comment 留痕说明，禁"升级后红线静默失效"。



## Optimizing `skills_enabled` Across All Profiles

### Workflow

1. **Survey current state** — parse `profiles.yaml` to see each profile's
   `skills_enabled` and list all on-disk categories with skill counts.
2. **Research per-role** — dispatch parallel subagents to investigate
   mainstream GitHub projects/tools for each role domain. Map tools to
   Hermes skill categories.
3. **Update `profiles.yaml`** — set `skills_enabled` per profile based on
   research recommendations.
4. **Regenerate + verify** — run `generate-configs.py`, check the
   `skills: mode=allowlist enabled=N disabled=M` output per profile.

### Key principles (research-validated)

- **Every worker needs `autonomous-ai-agents`** — ACP delegation to Claude
  Code/Codex is universally valuable for code generation/analysis.
- **Orchestrator needs `devops` + `software-development`** — for
  `kanban-orchestrator` (decomposition playbook), `kanban-handoff-contract`,
  `kanban-goal-mode`.
- **Role-specific categories matter**:
  - reviewer + `cybersecurity` (SAST/OWASP/vulnerability context)
  - tester + `data-science` (coverage analysis, flaky test statistics)
  - deployer + `mcp` (cloud API access, K8s querying)
  - architect + `creative` (architecture diagrams, excalidraw)
  - PM + `email` (stakeholder communication)
  - requirement-analyst + `mcp` (OpenAPI validators, Gherkin parsers)
- **data-science and mlops are NOT universal** — only enable for roles that
  actually do data analysis or ML work.

### Research methodology that worked

Dispatch 3 parallel `delegate_task` subagents, each covering 3 roles:
- Subagent 1: architect + PM + requirement-analyst (roles with 0 skills_enabled)
- Subagent 2: deployer + reviewer + tester (roles with minimal skills)
- Subagent 3: orchestrator + coder + researcher (assess existing config)

Each subagent queries GitHub API for star counts, descriptions, and searches
for top repos per category. Maps findings to Hermes skill categories with
rationale. Total research time ~15-20 minutes for all 3 in parallel.

## Bug: `environment_hint` Lost When Shared `agent` Config Exists

### Symptom

After regenerating configs, profiles have no `environment_hint` in their
`config.yaml`. Workers can't find their `_rules.md` file.

### Root cause

`generate_config_yaml()` used:
```python
"agent": agent_cfg if agent_cfg else {
    ...,
    "environment_hint": profile_cfg.get("environment_hint", ""),
},
```
When `shared_config.agent` exists (always true in this setup), the `else`
branch never runs, so `environment_hint` is never set.

### Fix

After the `cfg` dict construction, inject `environment_hint` separately:
```python
if agent_cfg and profile_cfg.get("environment_hint"):
    cfg["agent"]["environment_hint"] = profile_cfg["environment_hint"]
```

**Caution when patching `generate-configs.py`**: The `cfg` dict was originally
a single inline literal. Extracting the injection requires breaking subsequent
keys into separate `cfg["key"] = { ... }` assignments. Watch for indentation
errors and unmatched braces — lint after every patch step.

### Verification

```bash
grep -l 'environment_hint' ~/.hermes/profiles/*/config.yaml | wc -l
# Should equal the number of profiles
```

## Bug: `ALL_CATEGORIES` Missing New Skill Categories

### Symptom

Generator prints `PLATFORM-DRIFT` warnings. Skills from the missing category
don't load in any profile, even when listed in `skills_enabled`.

### Fix

Add the new category to `ALL_CATEGORIES` in `generate-configs.py`:
```python
ALL_CATEGORIES = [
    "apikey-image-gen", "apple", "autonomous-ai-agents", "computer-use",
    "creative", "cybersecurity", "data-science", ...
    #                          ^--- add new categories here
]
```

### Verification

```bash
~/.hermes/hermes-agent/venv/bin/python3 ~/.hermes/shared/generate-configs.py 2>&1 | grep DRIFT
# Should show no output (all categories registered)
```

## Pitfalls

- **`hermes profile delete` requires interactive confirmation** — pipe the
  profile name: `echo "<name>" | hermes profile delete <name>`.
- **Hindsight bank API path is `/v1/default/banks/{id}/memories/recall`**,
  NOT `/api/v1/banks` or `/v1/banks`. The `/v1/default/` prefix is required.
- **`skill_manage` cannot edit symlinked skills** — if a skill in the active
  profile is a symlink to the `default` profile's skills dir, `skill_manage`
  fails with "not found in active profile". Use `skill_manage(action='create')`
  to create a new skill in the active profile instead, or edit the source file
  directly from the `default` profile.
- **YAML boolean trap** — `mode: off` becomes `False` in PyYAML. Always quote:
  `mode: 'off'`.
- **`generate-configs.py` dict restructuring** — when adding code between the
  `cfg = { ... }` literal and subsequent `cfg["platforms"] = ...` assignments,
  all keys after the insertion point must be converted from inline dict entries
  to separate assignments. Lint after every step.
- **`mcp_servers` and `clearances` are local-append config sections the
  generator does not carry** — they are not in PRESERVE_KEYS, so after
  `generate-configs.py` runs, inject them manually with PyYAML and restart the
  gateway. `config doctor` reports hand-injected sections as `stale`; that is
  expected for locally-appended sections and non-blocking. Do NOT re-run the
  generator to "clear" the warning — regeneration washes the injected sections
  away.
- **After merging a cloned profile's entry into `profiles.yaml`, verify its
  ownership fields point at the new name** — `kanban.default_assignee` and
  `environment_hint` can silently keep the clone source's values through the
  merge step. Check and fix before regenerating:

```bash
awk '/^  <new-name>:/{f=1;next} /^  [a-z0-9-]+:/{f=0} f' \
      ~/.hermes/shared/profiles.yaml | grep -E 'default_assignee|environment_hint'
# both lines must name <new-name>, not the clone source
```

## Related Skills

- **hermes-profile-config** — covers config editing patterns, write-guard
  rules, custom provider setup, .env management, gateway restart procedures.
  This skill (agent-profile-lifecycle) focuses on the create/delete/optimize
  workflow and complements hermes-profile-config.
- **hermes-agent** — bundled skill with CLI reference and general configuration.
